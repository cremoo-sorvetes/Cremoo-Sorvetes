import { timingSafeEqual } from 'node:crypto';
import { failure } from '../server/cash-gateway.js';
import { changeShop, cloudDatabase, identity, isStaff, jsonHandler, loadShop, readGateway, writeGateway } from '../server/cloud-store.js';
import { applyOnlinePayment } from '../src/store.js';
import { stoneCheckoutUrl } from '../src/delivery-payment.js';
import { scheduleFiscalOrder } from '../server/fiscal.js';
import { limitAction } from '../server/request-limits.js';
import { createStoneCheckout, stoneCheckoutState, stoneClosedOrder, stoneDeliveryConfig, stoneLinkId } from '../server/stone-checkout.js';

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const final = ['paid', 'cancelled', 'expired', 'failed'];

function displayPayment(record, order) {
  if (!record) return { state: 'new' };
  const { state, mode, paidAt, expiresAt, provider } = record;
  const url = provider === 'stone' && state === 'pending' && stoneCheckoutUrl(record.url);
  return { id: order.onlinePayment.id, state, mode, paidAt, ...(provider && { provider }),
    ...(url && { url, expiresAt }) };
}

async function publishPending(db, order, record) {
  const payment = displayPayment(record, order);
  if (order.onlinePayment.state === payment.state && order.onlinePayment.url === payment.url) return payment;
  const outcome = await changeShop(db, current => {
    const latest = current.orders.find(item => item.onlinePayment?.id === payment.id);
    if (!latest) throw failure(404, 'Pedido indisponível.');
    if (final.includes(latest.onlinePayment.state)) return { payment: latest.onlinePayment };
    return { data: applyOnlinePayment(current, payment.id, payment), payment };
  });
  return outcome.payment;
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

async function verify(db, order, record, cancel = false) {
  if (final.includes(order.onlinePayment.state)) return order.onlinePayment;
  if (!record?.checkoutId || final.includes(record.state)) return displayPayment(record, order);
  if (record.provider !== 'stone' || !stoneLinkId.test(record.checkoutId)) throw failure(409, 'Esta cobrança anterior precisa ser conferida pela loja.');
  const config = await readGateway(db, 'config', 'stone-checkout-' + record.mode);
  if (!config?.key) throw failure(503, 'O checkout Stone está indisponível.');
  const state = await stoneCheckoutState(config, order, record, cancel);
  return state === 'pending' ? publishPending(db, order, record) : settle(db, order, record, state);
}

async function start(db, order, record) {
  if (record?.provider === 'stone' && record.state === 'starting') return startStone(db, order, record);
  if (record) return verify(db, order, record);
  return startStone(db, order, null, await stoneDeliveryConfig(db));
}

async function startStone(db, order, existing, config = null) {
  const id = order.onlinePayment.id;
  config ??= await readGateway(db, 'config', 'stone-checkout-' + existing.mode);
  if (!config?.key) throw failure(503, 'Configure o checkout Stone em Gateways.');
  const record = existing ?? { state: 'starting', provider: 'stone', mode: config.mode, reference: 'cremoo-delivery-' + id, createdAt: Date.now() };
  if (!existing && !await writeGateway(db, 'delivery', id, record, true)) return verify(db, order, await readGateway(db, 'delivery', id));
  if (existing && Date.now() - record.createdAt < 10000) return displayPayment(record, order);
  let link;
  try { link = await createStoneCheckout(config, order, record, Boolean(existing)); }
  catch (error) {
    if (error.rejected && !existing) return settle(db, order, record, 'failed');
    throw error;
  }
  const pending = { ...record, ...link, state: 'pending' };
  await writeGateway(db, 'delivery', id, pending);
  return publishPending(db, order, pending);
}

async function stoneWebhook(db, req) {
  const expected = process.env.CREMOO_STONE_WEBHOOK_TOKEN;
  const token = req.query.token;
  if (!expected || expected.length < 32 || typeof token !== 'string' || Buffer.byteLength(expected) !== Buffer.byteLength(token)
    || !timingSafeEqual(Buffer.from(expected), Buffer.from(token))) throw failure(403, 'Webhook não autorizado.');
  const code = req.body?.data?.code;
  const id = typeof code === 'string' && code.startsWith('cremoo-delivery-') ? code.slice(16) : '';
  const type = req.body?.type;
  if (!uuid.test(id) || !['order.paid', 'order.payment_failed', 'order.canceled'].includes(type)) return { ok: true };
  const record = await readGateway(db, 'delivery', id);
  if (record?.provider !== 'stone') return { ok: true };
  if (!record.checkoutId) throw failure(503, 'A criação do checkout ainda está em verificação.');
  const { data } = await loadShop(db);
  const order = data.orders.find(item => item.onlinePayment?.id === id);
  if (!order || final.includes(order.onlinePayment.state)) return { ok: true };
  if ((await verify(db, order, record)).state === 'paid') return { ok: true };
  if (type === 'order.paid') throw failure(503, 'A liquidação Stone ainda está em confirmação.');
  const config = await readGateway(db, 'config', 'stone-checkout-' + record.mode);
  if (!config?.key || !await stoneClosedOrder(config, order, record, req.body.data.id)) {
    throw failure(503, 'O encerramento da cobrança Stone ainda está em confirmação.');
  }
  await settle(db, order, record, type === 'order.canceled' ? 'cancelled' : 'failed');
  return { ok: true };
}

export default jsonHandler(async req => {
  if (req.method !== 'POST') throw failure(405, 'Método não permitido.');
  const db = cloudDatabase();
  const action = req.query.action;
  if (action === 'stone-webhook') return stoneWebhook(db, req);
  if (!['start', 'status', 'cancel'].includes(action)) throw failure(404, 'Operação não encontrada.');
  const user = await identity(db, req);
  await limitAction(db, req, action === 'status' ? 'delivery-status' : 'delivery-change',
    { userId: user.id, limit: action === 'status' ? 90 : 18 });
  const id = req.body?.id;
  if (!uuid.test(id)) throw failure(400, 'Identificador de pagamento inválido.');
  const { data } = await loadShop(db);
  const order = data.orders.find(item => item.onlinePayment?.id === id && (isStaff(user) || item.customerId === user.id));
  if (!order) throw failure(404, 'Pedido indisponível.');
  if (final.includes(order.onlinePayment.state)) return order.onlinePayment;
  let record = await readGateway(db, 'delivery', id);
  if (action === 'start') return start(db, order, record);
  if (action === 'status') return record?.provider === 'stone' && record.state === 'starting'
    ? startStone(db, order, record) : verify(db, order, record);
  if (!record) {
    if (await writeGateway(db, 'delivery', id, { state: 'cancelled' }, true)) return settle(db, order, {}, 'cancelled');
    record = await readGateway(db, 'delivery', id);
  }
  const current = await verify(db, order, record);
  if (final.includes(current.state)) return settle(db, order, record, current.state);
  if (!record.checkoutId) throw failure(409, 'A criação da cobrança ainda está em verificação.');
  const result = await verify(db, order, record, true);
  if (!final.includes(result.state)) throw failure(409, 'Há uma tentativa de pagamento em andamento no checkout Stone.');
  return result;
});
