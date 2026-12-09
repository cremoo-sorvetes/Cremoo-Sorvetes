import { failure } from './cash-gateway.js';
import { onlineMethods } from '../src/delivery-payment.js';

export const stoneLinkId = /^pl_[a-zA-Z0-9]{8,64}$/;
const methodFor = order => onlineMethods[order.method];

async function pagarme(config, path, method = 'GET', request) {
  const host = config.mode === 'production' ? 'api.pagar.me' : 'sdx-api.pagar.me';
  const response = await fetch('https://' + host + '/core/v5' + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(7500),
    headers: { authorization: 'Basic ' + Buffer.from(config.key + ':').toString('base64'),
      accept: 'application/json', 'user-agent': 'CREMOO/1.0',
      ...(request && { 'content-type': 'application/json' }) },
    ...(request && { body: JSON.stringify(request) })
  }).catch(() => { throw failure(503, 'A Stone ainda não confirmou o checkout. Consulte novamente.'); });
  if (response.status === 204) return null;
  if (!response.ok) {
    const error = failure(502, 'O Pagar.me não confirmou a operação do checkout.');
    error.rejected = [400, 422].includes(response.status);
    throw error;
  }
  const result = await response.json().catch(() => null);
  if (!result || typeof result !== 'object') throw failure(502, 'O Pagar.me retornou um checkout inválido.');
  return result;
}

const paymentLink = (config, path, ...args) => pagarme(config, '/paymentlinks' + path, ...args);

function validateLink(link, order, record) {
  const methods = link.payment_settings?.accepted_payment_methods;
  if (!stoneLinkId.test(link.id) || record.checkoutId && record.checkoutId !== link.id
    || link.name !== record.reference || link.cart_settings?.total_cost !== order.total
    || !Array.isArray(methods) || methods.length !== 1 || methods[0] !== methodFor(order)) {
    throw failure(409, 'Os dados do checkout Stone divergiram do pedido.');
  }
}

export async function stoneCheckoutState(config, order, record, cancel = false) {
  const path = '/' + record.checkoutId;
  let link = await paymentLink(config, path);
  validateLink(link, order, record);
  if (link.total_paid_sessions === 1) return 'paid';
  if (cancel && link.status === 'active' && link.total_sessions === 0) {
    await paymentLink(config, path + '/cancel', 'PATCH');
    link = await paymentLink(config, path);
    validateLink(link, order, record);
    if (link.total_paid_sessions === 1) return 'paid';
  }
  if (link.total_paid_sessions !== 0 || link.total_sessions !== 0) return 'pending';
  if (link.status === 'cancelled') return 'cancelled';
  if (link.status === 'expired') return 'expired';
  return 'pending';
}

export async function stoneClosedOrder(config, order, record, gatewayId) {
  if (typeof gatewayId !== 'string' || !/^or_[A-Za-z0-9]{8,64}$/.test(gatewayId)) return false;
  const gatewayOrder = await pagarme(config, '/orders/' + gatewayId);
  return gatewayOrder.id === gatewayId && gatewayOrder.code === record.reference && gatewayOrder.amount === order.total
    && gatewayOrder.currency === 'BRL' && gatewayOrder.closed === true && ['canceled', 'failed'].includes(gatewayOrder.status)
    && Array.isArray(gatewayOrder.charges) && gatewayOrder.charges.length > 0
    && gatewayOrder.charges.every(charge => ['failed', 'canceled'].includes(charge.status));
}

export async function stoneFiscalAuthorization(config, order, fiscalAcquirer) {
  const reference = 'cremoo-delivery-' + order.onlinePayment.id;
  const result = await pagarme(config, '/orders?' + new URLSearchParams({ code: reference, page: '1', size: '2' }));
  const matches = result.data?.filter(entry => entry.code === reference && entry.status === 'paid' && entry.currency === 'BRL' && entry.amount === order.total);
  if (matches?.length !== 1 || !Array.isArray(matches[0].charges)) return null;
  const method = methodFor(order);
  const charges = matches[0].charges.filter(charge => charge.status === 'paid' && charge.payment_method === method && charge.amount === order.total);
  if (charges.length !== 1) return null;
  const transaction = charges[0].last_transaction;
  if (transaction?.success !== true || transaction.amount !== order.total || transaction.transaction_type !== method) return null;
  const code = method === 'pix' ? transaction.end_to_end_id : transaction.acquirer_auth_code;
  if (typeof code !== 'string' || !(method === 'pix' ? /^E[0-9A-Za-z]{31}$/ : /^[0-9A-Za-z]{1,20}$/).test(code)) return null;
  return { cnpj_credenciadora: fiscalAcquirer, numero_autorizacao: code };
}
