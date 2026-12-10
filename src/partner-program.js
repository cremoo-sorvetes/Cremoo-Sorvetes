export const partnerRoles = ['influencer', 'courier'];
export const deliveryReady = 'Pronto para coleta';
export const deliveryOnRoute = 'Saiu para entrega';
export const deliveryStatuses = ['Recebido', 'Em preparo', deliveryReady, deliveryOnRoute, 'Entregue'];
export const isPartnerCode = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

const brazilDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
});

export function brazilDay(value = new Date()) {
  const parts = Object.fromEntries(brazilDate.formatToParts(new Date(value)).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function payoutSunday(value) {
  const day = new Date(`${brazilDay(value)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 7 - day.getUTCDay());
  return day.toISOString().slice(0, 10);
}

export function orderReferral(state, code, customerId, merchandise) {
  if (!isPartnerCode(code) || !Number.isSafeInteger(merchandise) || merchandise < 0) return undefined;
  const match = Object.entries(state.partners ?? {}).find(([id, { influencer }]) =>
    id !== customerId && influencer?.active && influencer.code === code.toLowerCase());
  if (!match) return undefined;
  const [userId, { influencer }] = match;
  const amount = influencer.mode === 'fixed' ? influencer.value
    : Number((BigInt(merchandise) * BigInt(influencer.value) + 5000n) / 10000n);
  return { userId, amount };
}

export function partnerAccount(state, userId, now = new Date()) {
  const partner = state.partners?.[userId];
  if (!partner) return null;
  const today = brazilDay(now);
  const entries = (state.courierPayouts ?? []).filter(payout => payout.userId === userId);
  const payouts = entries.filter(payout => payout.paidAt && payout.role !== 'influencer');
  const paid = new Map(payouts.flatMap(payout => payout.orderIds.map(id => [id, payout.paidAt])));
  const paidCommissions = new Map(entries.filter(payout => payout.role === 'influencer' && payout.paidAt)
    .flatMap(payout => payout.orderIds.map(id => [id, payout.paidAt])));
  const deliveries = [];
  const commissions = [];
  for (const order of state.orders) {
    if (order.channel !== 'Delivery' || order.onlinePayment?.mode === 'sandbox') continue;
    if (order.courier?.userId === userId && order.courier.deliveredAt && order.status === 'Entregue') {
      deliveries.push({ orderId: order.id, amount: order.courier.amount, deliveredAt: order.courier.deliveredAt,
        dueDate: payoutSunday(order.courier.deliveredAt), paidAt: paid.get(order.id) });
    }
    if (order.referral?.userId === userId && order.onlinePayment?.state === 'paid' && order.status !== 'Cancelado') {
      commissions.push({ orderId: order.id, amount: order.referral.amount, created: order.created, paidAt: paidCommissions.get(order.id) });
    }
  }
  const due = deliveries.filter(item => item.amount > 0 && !item.paidAt && item.dueDate <= today);
  const upcoming = deliveries.filter(item => !item.paidAt && item.dueDate > today);
  const sum = items => items.reduce((total, item) => total + item.amount, 0);
  const commissionDue = commissions.filter(item => item.amount > 0 && !item.paidAt);
  const pendingPayouts = entries.filter(item => item.state === 'pending');
  return { influencer: partner.influencer, courier: partner.courier, pix: partner.pix,
    deliveries, commissions, payouts, due, dueTotal: sum(due), upcomingTotal: sum(upcoming),
    paidTotal: sum(payouts), commissionTotal: sum(commissions), commissionDue, pendingPayouts };
}

export function parsePix(type, input) {
  if (typeof input !== 'string') return null;
  const value = input.trim();
  const normalized = {
    CPF: () => value.replace(/[.\s-]/g, ''), CNPJ: () => value.replace(/[./\s-]/g, ''),
    PHONE: () => value.replace(/[()\s-]/g, ''), EMAIL: () => value.toLowerCase(), EVP: () => value.toLowerCase()
  };
  const rules = { CPF: /^\d{11}$/, CNPJ: /^\d{14}$/, PHONE: /^\+55\d{10,11}$/, EMAIL: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, EVP: /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/ };
  if (!Object.hasOwn(rules, type) || value.length > 150) return null;
  const key = normalized[type]();
  return rules[type].test(key) ? { type, key } : null;
}
