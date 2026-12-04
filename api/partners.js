import { createHmac } from 'node:crypto';
import { changeShop, cloudDatabase, identity, isStaff, jsonHandler, loadShop, readGateway, requireStaff, writeGateway } from '../server/cloud-store.js';
import { failure } from '../server/cash-gateway.js';
import { deliveryStatuses, isPartnerCode, parsePix, partnerAccount, partnerRoles } from '../src/partner-program.js';
import { stoneBank, stoneOperationKey } from '../server/stone-banking.js';
import { limitAction } from '../server/request-limits.js';

const paidDelivery = order => order.channel === 'Delivery' &&
  (order.onlinePayment ? order.onlinePayment.state === 'paid' : deliveryStatuses.includes(order.status));

function partnerTopic(userId) {
  return 'cremoo-partner-' + createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY)
    .update('partner-profile:' + userId).digest('hex');
}

async function notifyPartner(db, userId) {
  const channel = db.channel(partnerTopic(userId));
  try {
    // Only the authenticated profile endpoint returns the topic. Broadcast carries no customer data.
    await channel.httpSend('changed', {}, { timeout: 2500 });
  } catch { /* The profile also checks for changes if a broadcast is missed. */ }
  finally { await db.removeChannel(channel).catch(() => {}); }
}

export function updatePartners(state, userId, body, now = new Date()) {
  const { action, customerId } = body;
  if (action === 'pix') {
    const pix = parsePix(body.type, body.key);
    const partner = state.partners[userId];
    if (!partner?.courier && !partner?.influencer) throw failure(403, 'Este cadastro não tem perfil de parceiro.');
    if (!pix) throw failure(400, 'Confira o tipo e o formato da chave Pix.');
    return { data: { ...state, partners: { ...state.partners, [userId]: { ...partner, pix } } } };
  }
  if (action === 'configure') {
    if (!isPartnerCode(customerId) || !partnerRoles.includes(body.role) || typeof body.active !== 'boolean') {
      throw failure(400, 'Confira o cargo e o cadastro do cliente.');
    }
    const previous = state.partners[customerId] ?? {};
    const { role, active, mode, value } = body;
    if (!active && !previous[role]) return {};
    let profile = { ...previous[role], active };
    if (role === 'influencer' && active) {
      if (!Number.isSafeInteger(value) || value <= 0 || (mode === 'percent' ? value > 10000 : mode !== 'fixed')) {
        throw failure(400, 'Informe uma comissão fixa positiva ou uma porcentagem de até 100%.');
      }
      profile = { ...profile, mode, value, code: profile.code ?? crypto.randomUUID() };
    }
    return { data: { ...state, partners: { ...state.partners, [customerId]: { ...previous, [role]: profile } } } };
  }
  if (action === 'assign' || action === 'advance') {
    const order = state.orders.find(order => order.id === body.orderId && paidDelivery(order));
    const index = deliveryStatuses.indexOf(order?.status);
    if (index < 0 || index === deliveryStatuses.length - 1) throw failure(409, 'O pedido não está disponível para esta operação.');
    let updated;
    if (action === 'assign') {
      if (customerId !== null && !state.partners[customerId]?.courier?.active) throw failure(400, 'Selecione um entregador ativo.');
      updated = { ...order, courier: customerId ? { userId: customerId, amount: order.fee ?? 0 } : null };
    } else {
      if (body.fromStatus !== order.status) throw failure(409, 'O status do pedido já foi atualizado.');
      const status = deliveryStatuses[index + 1];
      updated = { ...order, status,
        ...(status === 'Entregue' && order.courier && { courier: { ...order.courier, deliveredAt: now.toISOString() } }) };
    }
    return { data: { ...state, orders: state.orders.map(item => item === order ? updated : item) } };
  }
  if (action === 'payout') {
    if (state.courierPayouts.some(item => item.userId === customerId && item.role !== 'influencer' && item.state === 'pending')) {
      throw failure(409, 'Consulte primeiro o Pix Stone que já está em andamento.');
    }
    const reference = typeof body.reference === 'string' ? body.reference.trim().toUpperCase() : '';
    const existing = state.courierPayouts.find(item => item.id === body.payoutId);
    if (existing && existing.userId === customerId && existing.reference === reference) return {};
    if (!isPartnerCode(body.payoutId) || !isPartnerCode(customerId) || !reference || reference.length > 120
      || !Array.isArray(body.orderIds) || !body.orderIds.length || new Set(body.orderIds).size !== body.orderIds.length
      || !Number.isSafeInteger(body.amount) || body.amount <= 0) throw failure(400, 'Confira os dados do repasse.');
    if (existing || state.courierPayouts.some(item => item.reference === reference)) throw failure(409, 'Este comprovante já foi registrado.');
    const account = partnerAccount(state, customerId, now);
    const due = account?.due.filter(item => body.orderIds.includes(item.orderId)) ?? [];
    if (!account?.pix || due.length !== body.orderIds.length || due.reduce((sum, item) => sum + item.amount, 0) !== body.amount) {
      throw failure(409, 'O saldo vencido mudou ou a chave Pix ainda não foi cadastrada.');
    }
    const payout = { id: body.payoutId, userId: customerId, reference, amount: body.amount,
      orderIds: due.map(item => item.orderId), paidAt: now.toISOString() };
    return { data: { ...state, courierPayouts: [payout, ...state.courierPayouts] } };
  }
  throw failure(400, 'Operação inválida.');
}

async function payPartner(db, body) {
  const { customerId, role, payoutId } = body;
  if (!isPartnerCode(customerId) || !isPartnerCode(payoutId) || !partnerRoles.includes(role)) throw failure(400, 'Repasse inválido.');
  const currentConfig = await readGateway(db, 'config', 'stone-banking');
  let attempt = await readGateway(db, 'stone-payout', payoutId);
  const { data: shop } = await loadShop(db);
  const existing = shop.courierPayouts.find(item => item.id === payoutId && item.userId === customerId && item.role === role);
  if (existing?.paidAt) return { state: 'paid' };
  if (existing && existing.state !== 'pending') return { state: existing.state };
  if (!attempt) {
    if (!currentConfig) throw failure(409, 'Configure a Conta Stone em Gateways.');
    if (body.confirm !== true) throw failure(400, 'Confirme o envio do repasse.');
    const account = partnerAccount(shop, customerId);
    const orders = role === 'courier' ? account?.due : account?.commissionDue;
    const amount = orders?.reduce((sum, item) => sum + item.amount, 0) ?? 0;
    if (!account?.pix || !amount || amount !== body.amount) throw failure(409, 'Confira o saldo atualizado e a chave Pix.');
    const next = { mode: currentConfig.mode, accountId: currentConfig.accountId, customerId, role, amount,
      key: account.pix.key, orderIds: orders.map(item => item.orderId) };
    attempt = await writeGateway(db, 'stone-payout', payoutId, next, true) ? next : await readGateway(db, 'stone-payout', payoutId);
  }
  if (!attempt || attempt.customerId !== customerId || attempt.role !== role) throw failure(409, 'Repasse divergente.');
  const claim = await changeShop(db, state => {
    const previous = state.courierPayouts.find(item => item.id === payoutId);
    if (previous) return { previous };
    if (state.courierPayouts.some(item => item.userId === customerId && item.role === role && item.state === 'pending')) {
      throw failure(409, 'Já há um Pix pendente. Consulte o repasse existente.');
    }
    const account = partnerAccount(state, customerId);
    const orders = role === 'courier' ? account?.due : account?.commissionDue;
    const found = orders?.filter(item => attempt.orderIds.includes(item.orderId)) ?? [];
    if (account?.pix?.key !== attempt.key || found.length !== attempt.orderIds.length || found.reduce((sum, item) => sum + item.amount, 0) !== attempt.amount) {
      throw failure(409, 'O saldo ou a chave Pix mudou. Revise o repasse.');
    }
    const hold = { id: payoutId, userId: customerId, role, provider: 'Stone', mode: attempt.mode,
      orderIds: attempt.orderIds, amount: attempt.amount, state: 'pending' };
    return { data: { ...state, courierPayouts: [hold, ...state.courierPayouts] } };
  });
  if (claim.previous?.state && claim.previous.state !== 'pending') return { state: claim.previous.state };
  if (claim.previous && (claim.previous.userId !== customerId || claim.previous.role !== role)) throw failure(409, 'Repasse divergente.');
  const base = '/pix/outbound_pix_payments';
  if (!attempt.paymentId) {
    const payment = await stoneBank(attempt, base, { operation: stoneOperationKey('pix-create', payoutId),
      body: { account_id: attempt.accountId, amount: attempt.amount, key: attempt.key, description: 'Repasse CREMOO' } });
    if (!isPartnerCode(payment.id) || payment.account_id !== attempt.accountId || payment.amount !== attempt.amount) {
      throw failure(502, 'A Stone ainda não confirmou os dados do Pix.');
    }
    attempt = { ...attempt, paymentId: payment.id };
    await writeGateway(db, 'stone-payout', payoutId, attempt);
  }
  const path = base + '/' + attempt.paymentId;
  const lookup = { operation: stoneOperationKey('pix-lookup', payoutId) };
  let payment = await stoneBank(attempt, path, lookup);
  if (payment.id !== attempt.paymentId || payment.amount !== attempt.amount || payment.account_id !== attempt.accountId) {
    throw failure(502, 'Os dados do Pix divergiram do repasse.');
  }
  if (payment.status === 'CREATED') {
    await stoneBank(attempt, path + '/actions/confirm', { body: {}, operation: stoneOperationKey('pix-confirm', payoutId) });
    payment = await stoneBank(attempt, path, lookup);
  }
  if (payment.id !== attempt.paymentId || payment.amount !== attempt.amount || payment.account_id !== attempt.accountId) {
    throw failure(502, 'Os dados do Pix divergiram do repasse.');
  }
  const state = payment.status === 'SETTLED' ? (attempt.mode === 'production' ? 'paid' : 'sandbox')
    : ['FAILED', 'REFUNDED', 'CANCELLED'].includes(payment.status) ? 'failed' : 'pending';
  if (state !== 'pending') {
    await changeShop(db, shop => ({ data: { ...shop, courierPayouts: shop.courierPayouts.map(item =>
      item.id === payoutId && item.state === 'pending' ? { ...item, state, reference: payment.end_to_end_id || attempt.paymentId,
        ...(state === 'paid' && { paidAt: payment.settled_at ?? new Date().toISOString() }) } : item) } }));
    await notifyPartner(db, customerId);
  }
  return { state };
}

export default jsonHandler(async req => {
  if (!['GET', 'POST'].includes(req.method)) throw failure(405, 'Método não permitido.');
  const db = cloudDatabase();
  const user = await identity(db, req);
  if (req.method === 'GET') {
    const { data, revision } = await loadShop(db);
    return { revision, account: partnerAccount(data, user.id), topic: partnerTopic(user.id) };
  }
  const body = req.body ?? {};
  if (body.action !== 'pix') requireStaff(user);
  const payout = ['stone-payout', 'payout'].includes(body.action);
  await limitAction(db, req, payout ? 'partner-payout' : 'partner-change', { userId: user.id, limit: payout ? 12 : 45 });
  if (body.action === 'stone-payout') return payPartner(db, body);
  if (body.action === 'configure') {
    if (!isPartnerCode(body.customerId)) throw failure(400, 'Cliente inválido.');
    const { data, error } = await db.auth.admin.getUserById(body.customerId);
    if (error && error.status !== 404) throw failure(503, 'Não foi possível consultar o cliente.');
    if (!data?.user || data.user.is_anonymous || isStaff(data.user)) throw failure(404, 'Cliente não encontrado.');
  }
  const changed = await changeShop(db, current => updatePartners(current, user.id, body));
  if (changed.data && (body.action === 'configure' || body.action === 'pix')) {
    await notifyPartner(db, body.action === 'configure' ? body.customerId : user.id);
  }
  return { ok: true };
});
