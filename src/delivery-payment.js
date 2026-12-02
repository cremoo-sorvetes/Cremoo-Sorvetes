export const onlineMethods = { Pix: 'PIX', 'Cartão de crédito': 'CREDIT_CARD' };

export async function deliveryPayment(action, order) {
  const response = await fetch('/api/delivery-payment/' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: order.onlinePayment.id, ...(action === 'start' && { method: order.method, total: order.total, number: order.id }) })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.state) throw new Error(result.error || 'O serviço de pagamento está indisponível.');
  return result;
}
