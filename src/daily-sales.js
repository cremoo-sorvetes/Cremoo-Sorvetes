import { methods, orderPayments, visibleToStore } from './store.js';

export const salesDay = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
});

export function summarizeDailySales(orders, now = new Date(), operations = []) {
  const today = salesDay.format(now);
  const channels = {
    Delivery: { count: 0, total: 0, payments: new Map() },
    PDV: { count: 0, total: 0, payments: new Map() }
  };
  const paymentMethods = new Set(methods);
  for (const order of orders) {
    if (!Object.hasOwn(channels, order.channel) || !visibleToStore(order)) continue;
    if (order.channel === 'PDV' && order.status !== 'Concluído') continue;
    if (order.channel === 'Delivery' && ['Cancelado', 'Cancelada'].includes(order.status)) continue;
    const created = new Date(order.onlinePayment?.paidAt ?? order.pointPayment?.paidAt ?? order.created);
    if (!Number.isFinite(created.getTime()) || salesDay.format(created) !== today) continue;
    if (!Number.isFinite(order.total)) continue;
    const channel = channels[order.channel];
    channel.count++;
    channel.total += order.total;
    for (const { method, amount } of orderPayments(order)) {
      paymentMethods.add(method);
      channel.payments.set(method, (channel.payments.get(method) ?? 0) + amount);
    }
  }
  for (const operation of operations) {
    if (operation.type !== 'exchange' || !operation.method || !Number.isFinite(operation.amount)) continue;
    const created = new Date(operation.created);
    if (!Number.isFinite(created.getTime()) || salesDay.format(created) !== today) continue;
    paymentMethods.add(operation.method);
    channels.PDV.total += operation.amount;
    channels.PDV.payments.set(operation.method, (channels.PDV.payments.get(operation.method) ?? 0) + operation.amount);
  }
  return { today, channels, paymentMethods: [...paymentMethods] };
}
