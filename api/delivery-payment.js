import { timingSafeEqual } from 'node:crypto';
import { failure } from '../server/cash-gateway.js';
import { changeShop, cloudDatabase, identity, isStaff, jsonHandler, loadShop, readGateway, writeGateway } from '../server/cloud-store.js';
import { applyOnlinePayment } from '../src/store.js';
import { checkoutMinutes, mercadoCheckoutUrl, onlineMethods, stoneCheckoutUrl } from '../src/delivery-payment.js';
import { scheduleFiscalOrder } from '../server/fiscal.js';
import { limitAction } from '../server/request-limits.js';
import { stoneCheckoutState, stoneClosedOrder, stoneLinkId } from '../server/stone-checkout.js';
import { mercadoConfig, mercadoGateway, mercadoNotification, mercadoPayment, mercadoReference, mpRequest, onlineOrderPayload } from '../server/mercado-pago.js';
import { pointPaymentAction, pointWebhook } from '../server/point-payments.js';

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const final = ['paid', 'cancelled', 'expired', 'failed'];

function displayPayment(record, order) {
  if (!record) return { state: 'new' };
  const { state, mode, paidAt, expiresAt, provider } = record;
  const url = state === 'pending' && (provider === mercadoGateway ? mercadoCheckoutUrl(record.url) :
    provider === 'stone' ? stoneCheckoutUrl(record.url) : null);
  return { id: order.onlinePayment.id, state, mode, paidAt, ...(provider && { provider }),
    ...(url && { url, expiresAt }) };
}

async function publishPending(db, order, record) {
  const payment = displayPayment(record, order);
  if (order.onlinePayment.state === payment.state && order.onlinePayment.url === payment.url) return payment;
  const outcome = await changeShop(db, current => {
    const latest = current.orders.find(item => item.onlinePayment?.id === payment.id);
    if (!latest) throw failure(404, 'Pedido indisponível.');
    if (final.includes(latest.onlinePayment.state) || (latest.onlinePayment.state === 'pending' && payment.state === 'starting')) {
      return { payment: latest.onlinePayment };
    }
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
  await writeGateway(db, 'delivery', id, next);
  if (state === 'paid') scheduleFiscalOrder(db, order.id);
  return displayPayment(next, order);
}

async function verify(db, order, record, cancel = false) {
  if (final.includes(order.onlinePayment.state)) return order.onlinePayment;
  if (!record?.checkoutId || final.includes(record.state)) return displayPayment(record, order);
  if (record.provider === mercadoGateway) {
    const config = await mercadoConfig(db, 'online');
    if (config.account !== record.account) throw failure(409, 'A cobrança pertence a outra conta do Mercado Pago.');
    const path = '/v1/orders/' + encodeURIComponent(record.checkoutId);
    const remote = await mpRequest(config.token, cancel ? path + '/cancel' : path,
      cancel ? { method: 'POST', attempt: 'cancel-' + order.onlinePayment.id } : {});
    return reconcileMercado(db, order, record, remote);
  }
  if (record.provider !== 'stone' || !stoneLinkId.test(record.checkoutId)) throw failure(409, 'Esta cobrança anterior precisa ser conferida pela loja.');
  const config = await readGateway(db, 'config', 'stone-checkout-' + record.mode);
  if (!config?.key) throw failure(503, 'O checkout Stone está indisponível.');
  const state = await stoneCheckoutState(config, order, record, cancel);
  return state === 'pending' ? publishPending(db, order, record) : settle(db, order, record, state);
}

async function start(db, order, record, user) {
  if (record && (record.provider !== mercadoGateway || record.state !== 'starting')) return verify(db, order, record);
  const config = await mercadoConfig(db, 'online');
  const id = order.onlinePayment.id;
  if (!record) {
    const payer = user.id === order.customerId ? user.email : (await db.auth.admin.getUserById(order.customerId)).data?.user?.email;
    if (!payer) throw failure(409, 'Confirme o e-mail do titular do pedido para pagar.');
    const next = { state: 'starting', provider: mercadoGateway, mode: 'production', account: config.account,
      reference: mercadoReference('delivery', id), createdAt: Date.now(), payer };
    record = await writeGateway(db, 'delivery', id, next, true) ? next : await readGateway(db, 'delivery', id);
  }
  if (record.provider !== mercadoGateway || record.state !== 'starting') return verify(db, order, record);
  if (config.account !== record.account) throw failure(409, 'A cobrança pertence a outra conta do Mercado Pago.');
  let remote;
  try { remote = await mpRequest(config.token, '/v1/orders', { method: 'POST', attempt: id,
    body: onlineOrderPayload(order, record.payer, record.reference) }); }
  catch (error) {
    if (error.rejected) return settle(db, order, record, 'failed');
    throw error;
  }
  return reconcileMercado(db, order, record, remote);
}

async function reconcileMercado(db, order, record, remote) {
  const result = mercadoPayment(remote, { id: record.checkoutId, reference: record.reference, total: order.total,
    type: 'online', method: onlineMethods[order.method], account: record.account });
  const next = { ...record, checkoutId: result.remoteId,
    ...(result.transactionId && { transactionId: result.transactionId }), ...(result.authorization && { authorization: result.authorization }),
    ...(result.url && { url: result.url }),
    expiresAt: new Date(record.createdAt + checkoutMinutes * 60_000).toISOString(), state: result.state };
  if (result.state !== 'pending') return settle(db, order, next, result.state);
  if (!next.url) next.state = 'starting';
  if (record.checkoutId !== next.checkoutId || record.state !== next.state || record.url !== next.url) {
    const { error } = await db.from('cremoo_gateway').update({ data: next })
      .eq('kind', 'delivery').eq('id', order.onlinePayment.id).eq('data->>state', record.state);
    if (error) throw failure(503, 'Não foi possível registrar o checkout do Mercado Pago.');
  }
  return publishPending(db, order, next);
}

async function mercadoWebhook(db, req) {
  const config = await mercadoConfig(db, 'online');
  const id = mercadoNotification(req, config);
  const remote = await mpRequest(config.token, '/v1/orders/' + encodeURIComponent(id));
  const reference = typeof remote.external_reference === 'string' && remote.external_reference.startsWith('cremoo-delivery-')
    ? remote.external_reference.slice(16) : '';
  if (!uuid.test(reference) || remote.type !== 'online') return { ok: true };
  const record = await readGateway(db, 'delivery', reference);
  if (record?.provider !== mercadoGateway || record.account !== config.account) return { ok: true };
  const { data } = await loadShop(db);
  const order = data.orders.find(item => item.onlinePayment?.id === reference);
  if (order && !final.includes(order.onlinePayment.state)) await reconcileMercado(db, order, record, remote);
  return { ok: true };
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
  if (action === 'mercado-webhook') return mercadoWebhook(db, req);
  if (action === 'point-webhook') return pointWebhook(db, req);
  if (['point-start', 'point-status', 'point-cancel'].includes(action)) return pointPaymentAction(db, req, action);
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
  if (action === 'start' || (action === 'status' && record?.provider === mercadoGateway && record.state === 'starting')) {
    return start(db, order, record, user);
  }
  if (action === 'status') return verify(db, order, record);
  if (!record) {
    if (await writeGateway(db, 'delivery', id, { state: 'cancelled' }, true)) return settle(db, order, {}, 'cancelled');
    record = await readGateway(db, 'delivery', id);
  }
  const current = await verify(db, order, record);
  if (final.includes(current.state)) return settle(db, order, record, current.state);
  if (!record.checkoutId) throw failure(409, 'A criação da cobrança ainda está em verificação.');
  const result = await verify(db, order, record, true);
  if (!final.includes(result.state)) throw failure(409, 'Há uma tentativa de pagamento em andamento no checkout.');
  return result;
});
