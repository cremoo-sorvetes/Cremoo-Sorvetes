import { createHmac, timingSafeEqual } from 'node:crypto';
import { failure } from './cash-gateway.js';
import { readGateway } from './cloud-store.js';
import { checkoutMinutes, mercadoCheckoutUrl } from '../src/delivery-payment.js';

export const mercadoGateway = 'mercado-pago';
export const uuidPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
export const mercadoOrderId = /^ORD[A-Z0-9_-]{6,80}$/i;
export const cents = value => /^\d+(?:\.\d{1,2})?$/.test(String(value)) ? Math.round(Number(value) * 100) : null;
const amount = value => (value / 100).toFixed(2);
export const mercadoReference = (channel, id) => `cremoo-${channel}-${id}`;
const tokenPattern = /^APP_USR-[\w-]{15,230}$/;
const terminalPattern = /^[A-Za-z0-9_-]{8,100}$/;

export async function mpRequest(token, path, { method = 'GET', body, attempt, cancelAtTerminal } = {}) {
  const response = await fetch('https://api.mercadopago.com' + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/json',
      ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(attempt && { 'X-Idempotency-Key': attempt }),
      ...(cancelAtTerminal && { 'x-allow-cancelable-status': 'at_terminal' }) },
    body: body === undefined ? undefined : JSON.stringify(body)
  }).catch(() => { throw failure(503, 'O Mercado Pago não respondeu. Consulte a mesma operação novamente.'); });
  if (!response.ok) {
    const error = failure([401, 403].includes(response.status) ? 422 : response.status === 409 ? 409 : 502,
      [401, 403].includes(response.status) ? 'O Mercado Pago recusou as credenciais ou permissões.' :
        'O Mercado Pago não confirmou a operação. Consulte o status antes de cobrar novamente.');
    error.rejected = [400, 422].includes(response.status);
    throw error;
  }
  const data = await response.json().catch(() => null);
  if (!data || typeof data !== 'object') throw failure(502, 'O Mercado Pago retornou uma resposta inválida.');
  return data;
}

export function publicMercadoConfig(config) {
  if (!config) return null;
  return Object.fromEntries(['online', 'point'].map(channel => [channel, config[channel] && {
    hasToken: Boolean(config[channel].token), hasSecret: Boolean(config[channel].secret),
    ...(channel === 'point' && { terminalId: config[channel].terminalId }),
    account: config[channel].account, checkedAt: config[channel].checkedAt
  }]));
}

export async function configureMercado(input, saved) {
  const { channel } = input;
  if (!['online', 'point'].includes(channel)) throw failure(400, 'Selecione Delivery ou Point.');
  const previous = saved?.[channel];
  const token = String(input.token ?? '').trim() || previous?.token;
  const secret = String(input.secret ?? '').trim() || previous?.secret;
  const terminalId = String(input.terminalId ?? '').trim();
  if (!tokenPattern.test(token ?? '') || !/^[a-zA-Z0-9_-]{16,200}$/.test(secret ?? '')) {
    throw failure(422, 'Informe o Access Token de produção e a assinatura secreta do webhook da aplicação.');
  }
  if (channel === 'point' && !terminalPattern.test(terminalId)) throw failure(422, 'Informe o ID completo da Point.');
  const profile = await mpRequest(token, '/users/me');
  if (!/^\d+$/.test(String(profile.id)) || profile.site_id !== 'MLB' || profile.tags?.includes('test_user')) {
    throw failure(422, 'Vincule uma conta brasileira de produção do Mercado Pago.');
  }
  if (channel === 'point') {
    let valid = false;
    for (let offset = 0; offset < 250 && !valid; offset += 50) {
      const response = await mpRequest(token, '/terminals/v1/list?limit=50&offset=' + offset);
      const terminals = response.data?.terminals ?? response.terminals;
      if (!Array.isArray(terminals)) throw failure(502, 'Não foi possível listar as maquininhas da conta.');
      const terminal = terminals.find(item => item.id === terminalId);
      valid = terminal?.operating_mode?.toUpperCase() === 'PDV';
      if (terminal || terminals.length < 50) break;
    }
    if (!valid) throw failure(422, 'A Point não foi encontrada na conta em modo PDV. Verifique o ID e reinicie a maquininha após configurar o modo.');
  }
  return { ...saved, [channel]: { token, secret, account: String(profile.id), ...(channel === 'point' && { terminalId }),
    checkedAt: new Date().toISOString() } };
}

export async function mercadoConfig(db, channel) {
  const config = await readGateway(db, 'config', mercadoGateway + '-' + channel);
  if (!config?.token) throw failure(503, channel === 'online' ?
    'O pagamento online ainda não está configurado. Sua sacola foi mantida.' : 'Configure a Point em Configurações → Gateways.');
  return config;
}

export function onlineOrderPayload(order, payer, reference) {
  const origin = URL.parse(process.env.CREMOO_PUBLIC_URL || 'https://cremoo-sorvetes.vercel.app');
  if (!origin || origin.protocol !== 'https:' || origin.username || origin.password) throw failure(503, 'Configure o endereço HTTPS da loja.');
  const returnUrl = new URL('/#/history', origin).href;
  const total = amount(order.total);
  const pix = order.method === 'Pix';
  return {
    type: 'online', processing_mode: 'manual', external_reference: reference, total_amount: total, payer: { email: payer },
    items: [{ title: `MooBerry · Pedido #${order.id}`, unit_price: total, quantity: 1 }],
    expiration_time: `PT${checkoutMinutes}M`,
    config: { online: { success_url: returnUrl, failure_url: returnUrl, pending_url: returnUrl, auto_return: 'approved' },
      payment_method: { not_allowed_types: ['ticket', 'atm', 'debit_card', 'prepaid_card', 'account_money', 'wallet',
        pix ? 'credit_card' : 'bank_transfer'] } }
  };
}

export function pointOrderPayload(payment) {
  return { type: 'point', external_reference: mercadoReference('point', payment.id), expiration_time: 'PT5M',
    transactions: { payments: [{ amount: amount(payment.amount) }] },
    config: { point: { terminal_id: payment.terminalId, print_on_terminal: 'no_ticket' },
      payment_method: { default_type: payment.methodType } } };
}

export function mercadoPayment(remote, { id, reference, total, type, method, account }) {
  if (!mercadoOrderId.test(remote.id ?? '') || remote.id.toUpperCase().startsWith('ORDTST') || (id && remote.id !== id) || remote.type !== type ||
    remote.external_reference !== reference || (remote.currency && remote.currency !== 'BRL') ||
    (account && remote.user_id && String(remote.user_id) !== account)) {
    throw failure(409, 'Os dados do Mercado Pago divergiram do pedido.');
  }
  const payment = remote.transactions?.payments?.[0];
  const url = mercadoCheckoutUrl(remote.checkout_url ?? remote.config?.online?.checkout_url);
  const confirmed = remote.status_detail === 'accredited' || (type === 'point' && remote.status_detail === 'processed');
  if (remote.status === 'processed' && confirmed) {
    const methodType = payment?.payment_method?.type;
    const methodId = payment?.payment_method?.id;
    const correctMethod = method === 'pix' || method === 'qr' ? methodId === 'pix' || methodType === 'qr' : methodType === method;
    const paid = cents(payment?.paid_amount ?? payment?.amount);
    if (remote.transactions?.payments?.length !== 1 || !payment?.id || payment.status !== 'processed' ||
      payment.status_detail !== 'accredited' || paid !== total || !correctMethod ||
      (remote.total_amount != null && cents(remote.total_amount) !== total)) {
      throw failure(409, 'O meio ou o valor pago no Mercado Pago precisa ser conciliado com o pedido.');
    }
    const authorization = method === 'pix' || method === 'qr'
      ? payment.payment_method?.e2e_id?.replace(/^PIX(?=E[0-9A-Za-z]{31}$)/, '')
      : payment.authorization_code ?? payment.payment_method?.authorization_code;
    const validAuthorization = typeof authorization === 'string' &&
      (method === 'pix' || method === 'qr' ? /^E[\w]{31}$/ : /^[A-Za-z0-9]{1,20}$/).test(authorization);
    return { state: 'paid', remoteId: remote.id, transactionId: String(payment.id), paidAt: new Date().toISOString(),
      ...(validAuthorization && { authorization }) };
  }
  const state = remote.status === 'canceled' ? (remote.status_detail === 'expired' ? 'expired' : 'cancelled')
    : remote.status === 'expired' ? 'expired' : remote.status === 'failed' ? 'failed' : 'pending';
  return { state, remoteId: remote.id, ...(url && { url }) };
}

export function mercadoNotification(req, config) {
  const id = req.query?.['data.id'];
  const signature = req.headers['x-signature'];
  const requestId = req.headers['x-request-id'];
  if (!mercadoOrderId.test(id ?? '') || typeof requestId !== 'string' || !/^[\w-]{1,128}$/.test(requestId) ||
    typeof signature !== 'string' || signature.length > 240 || !config?.secret) throw failure(401, 'Webhook não autorizado.');
  const ts = /(?:^|,)\s*ts=(\d{10,13})(?:,|$)/.exec(signature)?.[1];
  const v1 = /(?:^|,)\s*v1=([a-f0-9]{64})(?:,|$)/i.exec(signature)?.[1];
  if (!ts || !v1) throw failure(401, 'Webhook não autorizado.');
  const expected = createHmac('sha256', config.secret).update(`id:${id.toLowerCase()};request-id:${requestId};ts:${ts};`).digest();
  if (!timingSafeEqual(expected, Buffer.from(v1, 'hex'))) throw failure(401, 'Webhook não autorizado.');
  const bodyId = req.body?.data?.id;
  return typeof bodyId === 'string' && bodyId.toLowerCase() === id.toLowerCase() ? bodyId : id;
}
