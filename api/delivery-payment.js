import { timingSafeEqual } from 'node:crypto';
import { asaas, failure } from '../server/cash-gateway.js';
import { changeShop, cloudDatabase, identity, isStaff, jsonHandler, loadShop, readGateway, writeGateway } from '../server/cloud-store.js';
import { applyOnlinePayment } from '../src/store.js';
import { onlineMethods } from '../src/delivery-payment.js';
import { scheduleFiscalOrder } from '../server/fiscal.js';

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const final = ['paid', 'cancelled', 'expired', 'failed'];

async function asaasConfig(db, mode) {
  const config = await readGateway(db, 'config', 'asaas');
  if (!config?.key || (mode && config.mode !== mode)) throw failure(503, 'O gateway Asaas está indisponível para este ambiente.');
  return config;
}

function displayPayment(record, order) {
  if (!record) return { state: 'new' };
  const { state, mode, checkoutId, paidAt } = record;
  const site = mode === 'sandbox' ? 'https://sandbox.asaas.com' : 'https://asaas.com';
  return { id: order.onlinePayment.id, state, mode, paidAt,
    ...(state === 'pending' && checkoutId && { url: site + '/checkoutSession/show?id=' + encodeURIComponent(checkoutId) }) };
}

async function settle(db, order, record, state) {
  const id = order.onlinePayment.id;
  const next = { ...record, state, ...(state === 'paid' && { paidAt: new Date().toISOString() }) };
  // The order transition is the source of truth. Concurrent callbacks cannot release stock twice.
  const outcome = await changeShop(db, current => {
    const latest = current.orders.find(item => item.onlinePayment?.id === id);
    if (!latest) throw failure(404, 'Pedido indisponível.');
    return { data: applyOnlinePayment(current, id, displayPayment(next, order)), payment: latest.onlinePayment };
  });
  if (final.includes(outcome.payment.state)) return outcome.payment;
  if (state === 'paid') scheduleFiscalOrder(db, order.id);
  await writeGateway(db, 'delivery', id, next);
  return displayPayment(next, order);
}

async function verify(db, order, record) {
  if (final.includes(order.onlinePayment.state)) return order.onlinePayment;
  if (!record?.checkoutId || final.includes(record.state)) return displayPayment(record, order);
  const config = await asaasConfig(db, record.mode);
  const query = new URLSearchParams({ checkoutSession: record.checkoutId, limit: '10' });
  const response = await asaas(config, '/payments?' + query, null, fetch);
  if (!Array.isArray(response.data)) throw failure(502, 'O gateway não confirmou a cobrança.');
  const paid = response.data.some(item => (item.checkoutSession == null || item.checkoutSession === record.checkoutId)
    && item.billingType === onlineMethods[order.method] && Math.round(Number(item.value) * 100) === order.total
    && !item.deleted && ['CONFIRMED', 'RECEIVED'].includes(item.status));
  return paid ? settle(db, order, record, 'paid') : displayPayment(record, order);
}

async function start(db, order, record) {
  if (record) return verify(db, order, record);
  const config = await asaasConfig(db);
  const id = order.onlinePayment.id;
  const base = process.env.CREMOO_DELIVERY_RETURN_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL && 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL);
  const callbackUrl = URL.parse(base || '');
  if (callbackUrl?.protocol !== 'https:') throw failure(503, 'Configure o endereço HTTPS de retorno do delivery.');
  callbackUrl.hash = '/history';
  const ref = 'cremoo-delivery-' + id;
  const attempt = { state: 'starting', mode: config.mode, reference: ref };
  if (!await writeGateway(db, 'delivery', id, attempt, true)) return verify(db, order, await readGateway(db, 'delivery', id));
  try {
    const checkout = await asaas(config, '/checkouts', {
      billingTypes: [onlineMethods[order.method]], chargeTypes: ['DETACHED'], minutesToExpire: 30,
      callback: { successUrl: callbackUrl.href, cancelUrl: callbackUrl.href, expiredUrl: callbackUrl.href },
      externalReference: ref, items: [{ name: 'Cremoo · Pedido #' + order.id, quantity: 1, value: order.total / 100 }]
    }, fetch);
    if (!uuid.test(checkout.id)) throw failure(502, 'O Asaas ainda não confirmou a abertura da cobrança.');
    const pending = { ...attempt, state: 'pending', checkoutId: checkout.id };
    await writeGateway(db, 'delivery', id, pending);
    const payment = displayPayment(pending, order);
    await changeShop(db, current => ({ data: applyOnlinePayment(current, id, payment) }));
    return payment;
  } catch (error) {
    if (error.rejected) return settle(db, order, attempt, 'failed');
    throw error;
  }
}

async function webhook(db, req) {
  const expected = process.env.CREMOO_ASAAS_WEBHOOK_TOKEN;
  const token = req.headers['asaas-access-token'];
  if (!expected || typeof token !== 'string' || Buffer.byteLength(expected) !== Buffer.byteLength(token)
    || !timingSafeEqual(Buffer.from(expected), Buffer.from(token))) throw failure(403, 'Webhook não autorizado.');
  const { event, checkout } = req.body ?? {};
  if (!uuid.test(checkout?.id) || !['CHECKOUT_PAID', 'CHECKOUT_EXPIRED', 'CHECKOUT_CANCELED'].includes(event)) return { ok: true };
  const { data, error } = await db.from('cremoo_gateway').select('id,data').eq('kind', 'delivery').eq('data->>checkoutId', checkout.id).maybeSingle();
  if (error) throw failure(503, 'Não foi possível localizar a cobrança.');
  // A callback can arrive before the API response has been linked.
  const id = data?.id ?? checkout.externalReference?.replace(/^cremoo-delivery-/, '');
  const record = data?.data ?? (uuid.test(id) ? await readGateway(db, 'delivery', id) : null);
  if (!record || (record.checkoutId && record.checkoutId !== checkout.id)) return { ok: true };
  const { data: state } = await loadShop(db);
  const order = state.orders.find(item => item.onlinePayment?.id === id);
  if (!order || final.includes(order.onlinePayment.state)) return { ok: true };
  const linked = { ...record, checkoutId: checkout.id };
  if (event === 'CHECKOUT_PAID') {
    const result = await verify(db, order, linked);
    if (result.state !== 'paid') throw failure(503, 'A liquidação ainda está em confirmação.');
  } else {
    const result = await verify(db, order, linked);
    if (result.state !== 'paid') await settle(db, order, linked, event === 'CHECKOUT_EXPIRED' ? 'expired' : 'cancelled');
  }
  return { ok: true };
}

export default jsonHandler(async req => {
  if (req.method !== 'POST') throw failure(405, 'Método não permitido.');
  const db = cloudDatabase();
  const action = req.query.action;
  if (action === 'webhook') return webhook(db, req);
  if (!['start', 'status', 'cancel'].includes(action)) throw failure(404, 'Operação não encontrada.');
  const user = await identity(db, req);
  const id = req.body?.id;
  if (!uuid.test(id)) throw failure(400, 'Identificador de pagamento inválido.');
  const { data } = await loadShop(db);
  const order = data.orders.find(item => item.onlinePayment?.id === id && (isStaff(user) || item.customerId === user.id));
  if (!order) throw failure(404, 'Pedido indisponível.');
  if (final.includes(order.onlinePayment.state)) return order.onlinePayment;
  let record = await readGateway(db, 'delivery', id);
  if (action === 'start') return start(db, order, record);
  if (action === 'status') return verify(db, order, record);
  if (!record) {
    if (await writeGateway(db, 'delivery', id, { state: 'cancelled' }, true)) return settle(db, order, {}, 'cancelled');
    record = await readGateway(db, 'delivery', id);
  }
  const current = await verify(db, order, record);
  if (final.includes(current.state)) return settle(db, order, record, current.state);
  if (!record.checkoutId) throw failure(409, 'A criação da cobrança ainda está em verificação.');
  const config = await asaasConfig(db, record.mode);
  await asaas(config, '/checkouts/' + record.checkoutId + '/cancel', {}, fetch);
  return settle(db, order, record, 'cancelled');
});
