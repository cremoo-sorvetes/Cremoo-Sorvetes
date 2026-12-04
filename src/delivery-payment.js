export const onlineMethods = { Pix: 'pix', 'Cartão de crédito': 'credit_card' };

export const stoneLinkMinutes = 30;

export function stoneCheckoutUrl(value) {
  if (typeof value !== 'string') return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  return url?.protocol === 'https:' && ['payment-link.pagar.me', 'checkout.pagar.me'].includes(url.hostname)
    && !url.username && !url.password && !url.port ? url.href : null;
}

export function deliveryPaymentLink(payment) {
  if (payment?.provider !== 'stone' || payment.state !== 'pending' || Date.parse(payment.expiresAt) <= Date.now()) return null;
  return stoneCheckoutUrl(payment.url);
}

export function openStoneCheckout(payment, destination = window.location) {
  const url = deliveryPaymentLink(payment);
  if (!url) return false;
  destination.assign(url);
  return true;
}
