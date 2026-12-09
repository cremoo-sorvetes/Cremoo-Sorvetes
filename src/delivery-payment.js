export const onlineMethods = { Pix: 'pix', 'Cartão de crédito': 'credit_card' };

export const checkoutMinutes = 30;

export function mercadoCheckoutUrl(value) {
  const url = typeof value === 'string' && URL.parse(value);
  return url?.protocol === 'https:' && ['www.mercadopago.com.br', 'www.mercadopago.com'].includes(url.hostname)
    && url.pathname.startsWith('/checkout/') && !url.username && !url.password && !url.port ? url.href : null;
}

export function stoneCheckoutUrl(value) {
  if (typeof value !== 'string') return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  return url?.protocol === 'https:' && ['payment-link.pagar.me', 'checkout.pagar.me'].includes(url.hostname)
    && !url.username && !url.password && !url.port ? url.href : null;
}

export function deliveryPaymentLink(payment) {
  if (payment?.state !== 'pending' || Date.parse(payment.expiresAt) <= Date.now()) return null;
  return payment.provider === 'mercado-pago' ? mercadoCheckoutUrl(payment.url)
    : payment.provider === 'stone' ? stoneCheckoutUrl(payment.url) : null;
}

export function openDeliveryCheckout(payment, destination = window.location) {
  const url = deliveryPaymentLink(payment);
  if (!url) return false;
  destination.assign(url);
  return true;
}
