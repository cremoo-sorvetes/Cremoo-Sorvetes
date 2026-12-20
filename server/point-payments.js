import { failure } from './cash-gateway.js';
import { changeShop, customerCodes, customerProfile, identity, loadShop } from './cloud-store.js';
import { canOperate, requireOperator } from './terminals.js';
import { addonFiscalReady, fiscalConfig, scheduleFiscalOrder } from './fiscal.js';
import { fiscalCpf } from '../src/fiscal-fields.js';
import { paidAddonProducts } from '../src/paid-addons.js';
import { posCartLines, registerOrder, subtotal } from '../src/store.js';
import { pointInProgress, pointMethods } from '../src/point-methods.js';
import { applyStockUses, lastStockUses } from '../src/recipe-stock.js';
import { limitAction } from './request-limits.js';
import { mercadoConfig, mercadoNotification, mercadoPayment, mercadoReference, mpRequest, pointOrderPayload, uuidPattern } from './mercado-pago.js';
import { orderInOperatorScope, terminalScope } from './store-scope.js';

function paymentResult(order) {
  return { payment: order.pointPayment, order };
}

async function reserve(db, body, config, user) {
  if (!Object.hasOwn(pointMethods, body.method ?? '')) throw failure(400, 'Selecione Pix, crédito ou débito na Point.');
  const cart = body.cart;
  if (!cart || typeof cart !== 'object' || Array.isArray(cart) || !Object.keys(cart).length || Object.keys(cart).length > 60 ||
    Object.entries(cart).some(([key, qty]) => key.length > 2048 || !Number.isSafeInteger(qty) || qty < 1 || qty > 100)) {
    throw failure(400, 'Confira os itens do pedido.');
  }
  const fiscal = await fiscalConfig(db);
  const cpf = fiscalCpf(body.fiscalCpf);
  const customerId = body.customerId ?? null;
  let customers = [];
  if (customerId !== null) {
    if (!uuidPattern.test(customerId)) throw failure(400, 'Cliente inválido.');
    const [{ data, error }, codes] = await Promise.all([db.auth.admin.getUserById(customerId), customerCodes(db, [customerId])]);
    if (error || !data?.user || data.user.is_anonymous || canOperate(data.user)) throw failure(400, 'Cliente indisponível.');
    customers = [customerProfile(data.user, codes.get(customerId))];
  }
  const result = await changeShop(db, current => {
    const existing = current.orders.find(item => item.pointPayment?.id === body.id);
    if (existing) {
      if (!orderInOperatorScope(current, user, existing)) throw failure(404, 'Cobrança indisponível.');
      return { order: existing };
    }
    const scope = user.terminal ? terminalScope(current, user.terminal.id) : null;
    const shift = scope ? scope.shift : current.shift;
    if (scope && scope.shift?.id !== body.shiftId) throw failure(409, 'O caixa mudou. Confira antes de iniciar a cobrança.');
    const terminalId = scope ? scope.store?.pointId : config.terminalId;
    if (!terminalId) throw failure(409, 'Cadastre a Point da loja em Lojas ou selecione uma forma externa.');
    if (current.orders.some(order => pointInProgress(order) && (order.pointPayment.terminalId === terminalId || order.shiftId === shift?.id))) {
      throw failure(409, 'Há uma cobrança aberta na Point. Consulte-a antes de iniciar outra.');
    }
    const posFiscalAddonIds = fiscal?.enabled && fiscal.pdv
      ? paidAddonProducts(current).filter(item => addonFiscalReady(fiscal, item.id)).map(item => item.id) : undefined;
    let items;
    try { items = posCartLines({ ...current, posFiscalAddonIds }, cart); }
    catch { throw failure(400, 'Confira as opções dos produtos.'); }
    const total = subtotal(items) - body.discount;
    if (items.length !== Object.keys(cart).length || !Number.isSafeInteger(body.discount) || body.discount < 0 ||
      !Number.isSafeInteger(total) || total <= 0 || body.expectedTotal !== total) throw failure(409, 'Confira os itens, o desconto e o total atualizado.');
    if (fiscal?.enabled && fiscal.pdv && total >= 1000000 && !cpf) throw failure(400, 'Informe o CPF do consumidor.');
    const pointAmount = Array.isArray(body.payments) ? body.payments.find(item => item?.method === body.method)?.amount : total;
    const pointPayment = { id: body.id, state: 'starting', account: config.account, terminalId,
      amount: pointAmount, methodType: pointMethods[body.method] };
    const registered = registerOrder({ ...current, shift, customers }, { channel: 'PDV', items, method: body.method, payments: body.payments,
      discount: body.discount, customerId, fiscalCpf: cpf, pointPayment, storeId: scope?.id });
    if (registered.error) throw failure(409, registered.error);
    if (user.terminal) Object.assign(registered.order, { terminalId: user.terminal.id, operator: user.user_metadata.name, operatorId: user.id });
    registered.data.shift = current.shift;
    return registered;
  });
  return result.order;
}

async function complete(db, order, result) {
  const outcome = await changeShop(db, current => {
    const latest = current.orders.find(item => item.id === order.id && item.pointPayment?.id === order.pointPayment.id);
    if (!latest) throw failure(404, 'Venda indisponível.');
    if (!pointInProgress(latest)) return { order: latest };
    const payment = { ...latest.pointPayment, ...result };
    const release = ['failed', 'expired', 'cancelled'].includes(payment.state);
    const updated = { ...latest, pointPayment: payment,
      status: payment.state === 'paid' ? 'Concluído' : release ? 'Cancelado' : latest.status };
    const stock = release ? applyStockUses(current, latest.items.map(item => ({ uses: lastStockUses(item), qty: item.qty })),
      1, `Reserva liberada · Pedido #${latest.id}`, new Date().toISOString()) : {};
    if (JSON.stringify(latest.pointPayment) === JSON.stringify(payment)) return { order: latest };
    return { data: { ...current, ...stock, orders: current.orders.map(item => item === latest ? updated : item) }, order: updated };
  });
  if (outcome.data && outcome.order.pointPayment.state === 'paid') scheduleFiscalOrder(db, outcome.order.id);
  return paymentResult(outcome.order);
}

async function sync(db, config, order, remote) {
  const payment = order.pointPayment;
  const result = mercadoPayment(remote, { id: payment.remoteId, reference: mercadoReference('point', payment.id),
    total: payment.amount, type: 'point', method: payment.methodType, account: payment.account });
  return complete(db, order, result);
}

export async function pointPaymentAction(db, req, action) {
  const user = await identity(db, req);
  requireOperator(user);
  await limitAction(db, req, 'mercado-point', { userId: user.id, limit: 60 });
  const body = req.body ?? {};
  if (!uuidPattern.test(body.id ?? '')) throw failure(400, 'Cobrança inválida.');
  const { data } = await loadShop(db);
  let order = data.orders.find(item => item.pointPayment?.id === body.id);
  if (order && !orderInOperatorScope(data, user, order)) throw failure(404, 'Cobrança indisponível.');
  if (order && !pointInProgress(order)) return paymentResult(order);
  const config = await mercadoConfig(db, 'point');
  if (!order) {
    if (action !== 'point-start') throw failure(404, 'Cobrança indisponível.');
    order = await reserve(db, body, config, user);
  }
  const payment = order.pointPayment;
  if (!pointInProgress(order)) return paymentResult(order);
  if (config.account !== payment.account) throw failure(409, 'Esta cobrança pertence a outra conta do Mercado Pago.');
  let remote;
  if (!payment.remoteId) {
    if (action === 'point-cancel') throw failure(409, 'Consulte o envio à maquininha antes de solicitar o cancelamento.');
    try {
      remote = await mpRequest(config.token, '/v1/orders', { method: 'POST', attempt: payment.id, body: pointOrderPayload(payment) });
    } catch (error) {
      if (error.rejected) return complete(db, order, { state: 'failed' });
      throw error;
    }
  } else {
    const path = '/v1/orders/' + encodeURIComponent(payment.remoteId);
    remote = await mpRequest(config.token, action === 'point-cancel' ? path + '/cancel' : path,
      action === 'point-cancel' ? { method: 'POST', attempt: 'cancel-' + payment.id, cancelAtTerminal: true } : {});
    if (action === 'point-cancel' && !remote.external_reference) remote = await mpRequest(config.token, path);
  }
  return sync(db, config, order, remote);
}

export async function pointWebhook(db, req) {
  const config = await mercadoConfig(db, 'point');
  const id = mercadoNotification(req, config);
  const remote = await mpRequest(config.token, '/v1/orders/' + encodeURIComponent(id));
  const reference = typeof remote.external_reference === 'string' && remote.external_reference.startsWith('cremoo-point-')
    ? remote.external_reference.slice(13) : '';
  if (remote.type !== 'point' || !uuidPattern.test(reference)) return { ok: true };
  const { data } = await loadShop(db);
  const order = data.orders.find(item => item.pointPayment?.id === reference);
  if (pointInProgress(order) && order.pointPayment.account === config.account) await sync(db, config, order, remote);
  return { ok: true };
}
