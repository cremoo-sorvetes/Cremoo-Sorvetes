import { createHmac } from 'node:crypto';
import { changeShop, cloudDatabase, identity, jsonHandler, loadShop, readGateway, requireStaff } from '../server/cloud-store.js';
import { failure } from '../server/cash-gateway.js';
import { brazilDay, deliveryOnRoute, deliveryReady, deliveryStatuses, influencerMetrics, isPartnerCode, parsePix, partnerAccount, partnerRoles } from '../src/partner-program.js';
import { confirmCourierHandoff, courierCode, courierSnapshot, paidDelivery } from '../server/courier.js';
import { stoneBank, stoneOperationKey } from '../server/stone-banking.js';
import { limitAction } from '../server/request-limits.js';
import { canOperate, requireOperator } from '../server/terminals.js';
import { orderInOperatorScope } from '../server/store-scope.js';
import { detectDeliveryTraffic } from '../server/delivery-activity.js';
import { processWithdrawal, runWithdrawals, verifyWithdrawalCron, withdrawalRequest } from '../server/partner-withdrawals.js';

async function recordReferral(db, req) {
  const { code, visitId } = req.body;
  if (!isPartnerCode(code) || !isPartnerCode(visitId) || detectDeliveryTraffic(req.headers['user-agent']) === 'bot') return { ok: true };
  await limitAction(db, req, 'referral-click', { ipLimit: 40 });
  const { data } = await loadShop(db);
  if (!Object.values(data.partners).some(({ influencer }) => influencer?.active && influencer.code === code.toLowerCase())) return { ok: true };
  const { error } = await db.from('cremoo_referral_clicks').upsert({ code, visit_id: visitId }, { ignoreDuplicates: true });
  if (error) throw failure(503, 'Não foi possível registrar o acesso.');
  return { ok: true };
}

async function influencerStats(db, state, userId) {
  const profile = state.partners[userId]?.influencer;
  if (!profile?.active) throw failure(403, 'A função de influencer está desativada.');
  const today = brazilDay();
  const ranges = [1, 7, 30].map(length => {
    const day = new Date(today + 'T00:00:00Z');
    day.setUTCDate(day.getUTCDate() - length + 1);
    return [length, day.toISOString().slice(0, 10), today];
  });
  const { data, error } = await db.rpc('cremoo_referral_click_days', { referral_code: profile.code, from_day: ranges[2][1] });
  const totals = influencerMetrics(state, userId, ranges);
  for (const [key, start, end] of ranges) {
    totals[key].clicks = error ? null : data.reduce((sum, item) => item.day >= start && item.day <= end ? sum + Number(item.clicks) : sum, 0);
  }
  return { totals };
}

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
      if (order.status === deliveryOnRoute && order.courier?.userId !== customerId
        && (!order.courier || !customerId || state.partners[order.courier.userId]?.courier?.active)) {
        throw failure(409, 'A entrega já saiu com um entregador.');
      }
      if (customerId !== null && !state.partners[customerId]?.courier?.active) throw failure(400, 'Selecione um entregador ativo.');
      if (customerId && customerId === order.customerId) throw failure(400, 'Escolha um entregador diferente do cliente do pedido.');
      if ((order.courier?.userId ?? null) === customerId) return {};
      updated = { ...order, courier: customerId ? { userId: customerId, amount: order.fee ?? 0 } : null };
    } else {
      if (body.fromStatus !== order.status) throw failure(409, 'O status do pedido já foi atualizado.');
      if (order.courier && [deliveryReady, deliveryOnRoute].includes(order.status)) {
        throw failure(409, 'A coleta e a entrega devem ser confirmadas pelo entregador com os códigos.');
      }
      const status = deliveryStatuses[index + 1];
      updated = { ...order, status };
    }
    return { data: { ...state, orders: state.orders.map(item => item === order ? updated : item) } };
  }
  if (action === 'payout') {
    const payoutRole = body.role ?? 'courier';
    if (!partnerRoles.includes(payoutRole)) throw failure(400, 'Tipo de repasse inválido.');
    if (state.courierPayouts.some(item => item.userId === customerId && (item.role ?? 'courier') === payoutRole && item.state === 'pending')) {
      throw failure(409, 'Consulte primeiro o repasse que já está em andamento.');
    }
    const reference = typeof body.reference === 'string' ? body.reference.trim().toUpperCase() : '';
    const existing = state.courierPayouts.find(item => item.id === body.payoutId);
    if (existing && existing.userId === customerId && existing.reference === reference) return {};
    if (!isPartnerCode(body.payoutId) || !isPartnerCode(customerId) || !reference || reference.length > 120
      || !Array.isArray(body.orderIds) || !body.orderIds.length || new Set(body.orderIds).size !== body.orderIds.length
      || !Number.isSafeInteger(body.amount) || body.amount <= 0) throw failure(400, 'Confira os dados do repasse.');
    if (existing || state.courierPayouts.some(item => item.reference === reference)) throw failure(409, 'Este comprovante já foi registrado.');
    const account = partnerAccount(state, customerId, now);
    const due = (payoutRole === 'influencer' ? account?.commissionDue : account?.due)?.filter(item => body.orderIds.includes(item.orderId)) ?? [];
    if (!account?.pix || due.length !== body.orderIds.length || due.reduce((sum, item) => sum + item.amount, 0) !== body.amount) {
      throw failure(409, 'O saldo vencido mudou ou a chave Pix ainda não foi cadastrada.');
    }
    const payout = { id: body.payoutId, userId: customerId, role: payoutRole, reference, amount: body.amount,
      orderIds: due.map(item => item.orderId), paidAt: now.toISOString() };
    return { data: { ...state, courierPayouts: [payout, ...state.courierPayouts] } };
  }
  throw failure(400, 'Operação inválida.');
}

async function payPartner(db, body) {
  const { customerId, role, payoutId } = body;
  if (!isPartnerCode(customerId) || !isPartnerCode(payoutId) || !partnerRoles.includes(role)) throw failure(400, 'Repasse inválido.');
  const attempt = await readGateway(db, 'stone-payout', payoutId);
  const { data: shop } = await loadShop(db);
  const existing = shop.courierPayouts.find(item => item.id === payoutId && item.userId === customerId && item.role === role);
  if (existing?.paidAt) return { state: 'paid' };
  if (existing && existing.state !== 'pending') return { state: existing.state };
  if (!existing || !attempt?.paymentId) throw failure(409, 'Os novos repasses são registrados pelo comprovante Pix.');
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
  const path = base + '/' + attempt.paymentId;
  const lookup = { operation: stoneOperationKey('pix-lookup', payoutId) };
  const payment = await stoneBank(attempt, path, lookup);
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
  if (req.method === 'GET' && req.query.withdrawals === 'cron') {
    verifyWithdrawalCron(req);
    return runWithdrawals(db);
  }
  if (req.method === 'POST' && req.body?.action === 'referral-click') return recordReferral(db, req);
  const user = await identity(db, req);
  if (req.method === 'GET') {
    if (req.query.pickup !== undefined) requireOperator(user);
    const { data, revision } = await loadShop(db);
    if (req.query.insights === '1') return influencerStats(db, data, user.id);
    if (req.query.courier === '1') return { ...courierSnapshot(data, user.id), revision };
    if (req.query.pickup !== undefined) {
      const id = req.query.pickup;
      if (typeof id !== 'string' || !/^\d+$/.test(id)) throw failure(400, 'Pedido inválido.');
      const order = data.orders.find(item => String(item.id) === id && paidDelivery(item));
      if (!order || !orderInOperatorScope(data, user, order)) throw failure(404, 'Pedido de delivery indisponível.');
      return { name: order.contact?.name ?? order.customerName ?? '', address: order.address,
        ...(order.status !== 'Entregue' && order.status !== deliveryOnRoute && { code: courierCode(order, 'pickup') }) };
    }
    return { revision, account: partnerAccount(data, user.id), topic: partnerTopic(user.id) };
  }
  const body = req.body ?? {};
  if (body.action === 'request-withdrawal') {
    await limitAction(db, req, 'request-withdrawal', { userId: user.id, limit: 6, ipLimit: 20 });
    const result = await changeShop(db, current => withdrawalRequest(current, user.id, body));
    if (result.data) await notifyPartner(db, user.id);
    return { state: result.withdrawal.state };
  }
  if (['courier-pickup', 'courier-deliver'].includes(body.action)) {
    await limitAction(db, req, 'courier-handoff', { userId: user.id, limit: 8, ipLimit: 24 });
    await changeShop(db, current => confirmCourierHandoff(current, user.id, body));
    const { data, revision } = await loadShop(db);
    return { ...courierSnapshot(data, user.id), revision };
  }
  if (['assign', 'advance'].includes(body.action)) requireOperator(user);
  else if (body.action !== 'pix') requireStaff(user);
  const payout = ['stone-payout', 'payout', 'approve-withdrawal'].includes(body.action);
  await limitAction(db, req, payout ? 'partner-payout' : 'partner-change', { userId: user.id, limit: payout ? 12 : 45 });
  if (body.action === 'stone-payout') return payPartner(db, body);
  if (body.action === 'approve-withdrawal') {
    if (!isPartnerCode(body.customerId)) throw failure(400, 'Cliente inválido.');
    const state = await processWithdrawal(db, body.payoutId, body.customerId);
    await notifyPartner(db, body.customerId);
    return { state };
  }
  if (body.action === 'configure') {
    if (!isPartnerCode(body.customerId)) throw failure(400, 'Cliente inválido.');
    const { data, error } = await db.auth.admin.getUserById(body.customerId);
    if (error && error.status !== 404) throw failure(503, 'Não foi possível consultar o cliente.');
    if (!data?.user || data.user.is_anonymous || canOperate(data.user)) throw failure(404, 'Cliente não encontrado.');
  }
  const changed = await changeShop(db, current => {
    if (user.terminal) {
      const order = current.orders.find(item => item.id === body.orderId);
      if (!order || !orderInOperatorScope(current, user, order)) throw failure(404, 'Pedido de delivery indisponível.');
    }
    return updatePartners(current, user.id, body);
  });
  if (changed.data && (body.action === 'configure' || body.action === 'pix')) {
    await notifyPartner(db, body.action === 'configure' ? body.customerId : user.id);
  }
  return { ok: true };
});
