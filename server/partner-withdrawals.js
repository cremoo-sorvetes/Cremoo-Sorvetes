import { createPrivateKey, randomUUID, sign, timingSafeEqual } from 'node:crypto';
import { changeShop, loadShop } from './cloud-store.js';
import { failure } from './cash-gateway.js';
import { isPartnerCode, nextWithdrawal, partnerAccount, partnerRoles } from '../src/partner-program.js';

export function withdrawalRequest(state, userId, { role, amount: expectedAmount, pix }, now = new Date()) {
  if (!partnerRoles.includes(role)) throw failure(400, 'Selecione o saldo que deseja sacar.');
  const account = partnerAccount(state, userId, now);
  if (!account?.[role]) throw failure(403, 'Saldo indisponível para esta conta.');
  if (!account.pix) throw failure(400, 'Salve uma chave Pix antes de solicitar o saque.');
  const existing = account.withdrawals.find(item => item.role === role && ['requested', 'pending', 'review'].includes(item.state));
  if (existing) return { withdrawal: existing };
  if (account.pendingPayouts.some(item => (item.role ?? 'courier') === role)) {
    throw failure(409, 'Aguarde a confirmação do repasse anterior.');
  }
  const available = role === 'influencer' ? account.commissionDue : account.deliveries.filter(item => !item.paidAt && item.amount > 0);
  const amount = available.reduce((total, item) => total + item.amount, 0);
  if (!Number.isSafeInteger(amount) || amount < 100) throw failure(409, 'O saldo disponível para saque precisa ser de pelo menos R$ 1,00.');
  if (expectedAmount !== amount || pix?.type !== account.pix.type || pix?.key !== account.pix.key) {
    throw failure(409, 'O saldo ou a chave Pix mudou. Confira os dados e solicite novamente.');
  }
  const withdrawal = { id: randomUUID(), userId, role, provider: 'Mercado Pago', state: 'requested', amount,
    pix: account.pix, orderIds: available.map(item => item.orderId), scheduledAt: nextWithdrawal(now),
    requestedAt: now.toISOString() };
  return { data: { ...state, courierPayouts: [withdrawal, ...state.courierPayouts] }, withdrawal };
}

export function verifyWithdrawalCron(req) {
  const secret = process.env.CRON_SECRET;
  const sent = req.headers.authorization;
  if (!secret || typeof sent !== 'string') throw failure(401, 'Acesso restrito ao agendamento.');
  const expected = Buffer.from('Bearer ' + secret);
  const received = Buffer.from(sent);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    throw failure(401, 'Acesso restrito ao agendamento.');
  }
}

function payoutClient() {
  const token = process.env.MERCADO_PAGO_PAYOUTS_ACCESS_TOKEN;
  const pem = process.env.MERCADO_PAGO_PAYOUTS_PRIVATE_KEY;
  if (!token || !pem) throw failure(503, 'Os saques aguardam a configuração do Mercado Pago.');
  let key;
  try { key = createPrivateKey(pem.replace(/\\n/g, '\n')); }
  catch { throw failure(503, 'Confira a chave de assinatura dos saques.'); }
  if (key.asymmetricKeyType !== 'ed25519') throw failure(503, 'A chave de assinatura dos saques precisa ser Ed25519.');

  return async (path, body, id) => {
    const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' };
    if (body) Object.assign(headers, {
      'Content-Type': 'application/json', 'X-Idempotency-Key': id, 'X-enforce-signature': 'true',
      'X-signature': sign(null, Buffer.from(body), key).toString('base64')
    });
    let response;
    try {
      response = await fetch('https://api.mercadopago.com/v1/payouts' + path, {
        headers, method: body ? 'POST' : 'GET', body, signal: AbortSignal.timeout(6500)
      });
    } catch { throw failure(502, 'Mercado Pago indisponível. O saque ainda aguarda confirmação.'); }
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) throw failure(502, 'Mercado Pago não confirmou a operação do saque.');
    return result;
  };
}

function patchWithdrawal(state, id, fields) {
  return { ...state, courierPayouts: state.courierPayouts.map(item => item.id === id ? { ...item, ...fields } : item) };
}

export async function processWithdrawal(db, id, customerId, now = new Date()) {
  if (!isPartnerCode(id)) throw failure(400, 'Saque inválido.');
  const send = payoutClient();
  const { item } = await changeShop(db, state => {
    const payout = state.courierPayouts.find(item => item.id === id && item.provider === 'Mercado Pago'
      && (!customerId || item.userId === customerId));
    if (!payout) throw failure(404, 'Saque indisponível.');
    if (payout.state !== 'requested' || (!customerId && payout.scheduledAt > now.toISOString())) return { item: payout };
    const account = partnerAccount({ ...state, courierPayouts: state.courierPayouts.filter(item => item.id !== id) }, payout.userId, now);
    const earnings = payout.role === 'influencer' ? account?.commissionDue : account?.deliveries.filter(item => !item.paidAt);
    const total = earnings?.filter(item => payout.orderIds.includes(item.orderId)).reduce((sum, item) => sum + item.amount, 0);
    const fields = total === payout.amount
      ? { state: 'pending', submittedAt: now.toISOString() }
      : { state: 'failed', finishedAt: now.toISOString() };
    return { data: patchWithdrawal(state, id, fields), item: { ...payout, ...fields } };
  });
  if (item.state !== 'pending') return item.state;
  let { remoteId, transactionId } = item;
  if (!remoteId || !transactionId) {
    // Keep uncertain transfers reserved after the retry window until they are reconciled.
    if (now - Date.parse(item.submittedAt) > 15 * 60_000) return 'review';
    const payload = JSON.stringify({
      external_reference: item.id,
      transactions: [{ type: 'pix', external_reference: item.id,
        pix: { type: item.pix.type === 'EVP' ? 'PIX_CODE' : item.pix.type, chave: item.pix.key },
        amount: { currency: 'BRL', value: item.amount / 100 } }]
    });
    const created = await send('', payload, item.id);
    remoteId = created.id;
    transactionId = created.transactions?.[0]?.id;
    if (!remoteId || !transactionId) throw failure(502, 'A transferência ainda aguarda identificação pelo Mercado Pago.');
    await changeShop(db, state => {
      const current = state.courierPayouts.find(row => row.id === id);
      if (current.state !== 'pending' || current.remoteId) return {};
      return { data: patchWithdrawal(state, id, { remoteId, transactionId }) };
    });
  }
  const transaction = await send('/' + encodeURIComponent(remoteId) + '/transactions/' + encodeURIComponent(transactionId));
  if (transaction.id !== transactionId || transaction.external_reference !== id || transaction.amount?.currency !== 'BRL'
    || Math.round(transaction.amount.value * 100) !== item.amount) {
    throw failure(502, 'O Mercado Pago retornou dados divergentes para o saque.');
  }
  const status = transaction.status === 'success' && transaction.status_detail === 'accredited' ? 'paid'
    : ['error', 'canceled'].includes(transaction.status) ? 'failed' : 'pending';
  if (status !== 'pending') await changeShop(db, state => {
    if (state.courierPayouts.find(row => row.id === id)?.state !== 'pending') return {};
    return { data: patchWithdrawal(state, id, { state: status, finishedAt: now.toISOString(),
      ...(status === 'paid' && { paidAt: now.toISOString(), reference: transactionId }) }) };
  });
  return status;
}

export async function runWithdrawals(db, now = new Date()) {
  if (!process.env.MERCADO_PAGO_PAYOUTS_ACCESS_TOKEN || !process.env.MERCADO_PAGO_PAYOUTS_PRIVATE_KEY) {
    return { attempted: 0, errors: 0 };
  }
  const { data } = await loadShop(db);
  const current = data.courierPayouts.filter(item => item.provider === 'Mercado Pago'
    && (item.state === 'requested' && item.scheduledAt <= now.toISOString()
      || item.state === 'pending' && (item.remoteId || now - Date.parse(item.submittedAt) <= 15 * 60_000)));
  const queue = current.sort((a, b) => (a.lastCheckedAt ?? '').localeCompare(b.lastCheckedAt ?? '')
    || a.scheduledAt.localeCompare(b.scheduledAt)).slice(0, 12);
  if (!queue.length) return { attempted: 0, errors: 0 };
  await changeShop(db, state => ({ data: { ...state, courierPayouts: state.courierPayouts.map(item =>
    queue.some(queued => queued.id === item.id) ? { ...item, lastCheckedAt: now.toISOString() } : item) } }));
  const result = await Promise.allSettled(queue.map(item => processWithdrawal(db, item.id, undefined, now)));
  return { attempted: queue.length, errors: result.filter(item => item.status === 'rejected').length };
}
