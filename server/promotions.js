import { failure } from './cash-gateway.js';
import { campaigns, learnPurchases, selectCampaign } from './marketing.js';
import { isPartnerCode } from '../src/partner-program.js';

export const couponCode = value => typeof value === 'string' ? value.trim().toUpperCase() : '';
const validCode = /^[A-Z0-9][A-Z0-9-]{2,23}$/;
const day = /^\d{4}-\d{2}-\d{2}$/;
const todayInStore = now => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' }).format(now);

export function prepareCoupon(input) {
  const code = couponCode(input.code);
  const { type, segment = '', customerId = '', expires = '', amount, minimum = 0 } = input;
  if (!validCode.test(code) || !['percent', 'fixed'].includes(type) || typeof input.active !== 'boolean'
    || !Number.isSafeInteger(amount) || amount <= 0 || amount > (type === 'percent' ? 10000 : 1000000)
    || !Number.isSafeInteger(minimum) || minimum < 0 || minimum > 1000000
    || (segment && !Object.hasOwn(campaigns, segment)) || (customerId && !isPartnerCode(customerId))
    || (expires && (!day.test(expires) || !Number.isFinite(Date.parse(expires))
      || new Date(expires).toISOString().slice(0, 10) !== expires))) {
    throw failure(422, 'Confira código, desconto, público, mínimo e vencimento do cupom.');
  }
  return { code, type, segment, customerId, expires, active: input.active, amount, minimum };
}

export function customerInsights(state, userId, orders = state.orders, now = Date.now()) {
  const profile = learnPurchases(orders, userId, now);
  const product = state.products.find(item => item.id === profile.favoriteId && item.active);
  const mostOrdered = state.products.find(item => item.id === profile.mostOrdered?.id)?.name || profile.mostOrdered?.name || null;
  return { profile, favorite: product?.name ?? null, mostOrdered,
    segment: selectCampaign({ ...profile, favoriteId: product?.id ?? null }) };
}

export function couponEligible(coupon, userId, segment, now = new Date()) {
  return Boolean(coupon?.active && (!coupon.expires || coupon.expires >= todayInStore(now))
    && (!coupon.customerId || coupon.customerId === userId) && (!coupon.segment || coupon.segment === segment));
}

export function couponUsed(orders, userId, code) {
  return orders.some(order => order.customerId === userId && order.couponCode === code && order.status !== 'Cancelado'
    && !['failed', 'expired', 'cancelled'].includes(order.onlinePayment?.state));
}

export function quoteCoupon(state, userId, rawCode, amount, fee, now = new Date()) {
  const code = couponCode(rawCode);
  const coupon = Object.hasOwn(state.coupons ?? {}, code) ? state.coupons[code] : null;
  const segment = coupon?.segment ? customerInsights(state, userId, state.orders, now.getTime()).segment : '';
  if (!couponEligible(coupon, userId, segment, now) || couponUsed(state.orders, userId, code)) {
    throw failure(409, 'Este cupom não está disponível para sua conta ou já foi usado.');
  }
  if (amount < coupon.minimum) throw failure(409, 'Seu pedido ainda não atingiu o mínimo para este cupom.');
  const discount = Math.min(coupon.type === 'percent' ? Math.round(amount * coupon.amount / 10000) : coupon.amount, amount, amount + fee - 1);
  if (discount <= 0) throw failure(409, 'O valor da sacola não permite aplicar este cupom.');
  return { code, discount, total: amount + fee - discount };
}
