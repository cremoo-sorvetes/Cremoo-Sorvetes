import { cashDate, summarizeCashMonth } from '../src/cash-closing.js';
import { cashBalance } from '../src/pos-operations.js';
import { storeInventoryRows } from '../src/store-inventory.js';
import { visibleToStore } from '../src/store.js';

export function storeDashboard(data, store, today) {
  const shift = data.storeShifts[store.id] ?? null;
  const orders = data.orders.filter(order => order.storeId === store.id);
  const operations = data.cashOperations.filter(operation => operation.storeId === store.id);
  const closings = data.shifts.filter(item => item.storeId === store.id);
  const dailyClosings = closings.filter(item => (item.businessDay ?? cashDate(item.closed)) === today);
  const recentClosings = [...closings].sort((a, b) => b.closed.localeCompare(a.closed)).slice(0, 10);
  const sales = orders.filter(order => cashDate(order.created) === today && visibleToStore(order)
    && (order.channel === 'PDV' ? order.status === 'Concluído' : !['Cancelado', 'Cancelada'].includes(order.status)));
  const todayOperations = operations.filter(operation => cashDate(operation.created) === today);
  const inventory = storeInventoryRows(data, store.id);
  const entries = data.movements.filter(movement => movement.storeId === store.id && cashDate(movement.created) === today);
  const activity = [
    ...sales.map(order => ({ id: 'sale-' + order.id, created: order.created, label: `${order.channel} · Pedido #${order.id}`, amount: order.total })),
    ...todayOperations.map(operation => ({ id: operation.id, created: operation.created,
      label: operation.type === 'withdrawal' ? 'Sangria' : `Troca · Pedido #${operation.orderId}`,
      amount: operation.type === 'withdrawal' ? -operation.amount : operation.amount })),
    ...entries.map(movement => ({ id: movement.id, created: movement.created, label: movement.product,
      quantity: movement.qty, unit: movement.unit ?? 'un.', detail: movement.note })),
    ...dailyClosings.map(item => ({ id: 'close-' + item.id, created: item.closed, label: 'Fechamento de caixa', detail: item.closedBy?.operator ?? item.operator })),
    ...[...dailyClosings, ...(shift ? [shift] : [])].filter(item => cashDate(item.created) === today)
      .map(item => ({ id: 'open-' + item.id, created: item.created, label: 'Abertura de caixa', detail: item.operator }))
  ].sort((a, b) => b.created.localeCompare(a.created)).slice(0, 24);
  return {
    ...store, shift, expected: shift ? cashBalance({ shift, orders, cashOperations: operations }).expected : null,
    sales: sales.reduce((sum, order) => sum + order.total, 0), salesCount: sales.length,
    closing: recentClosings, month: summarizeCashMonth(closings, today.slice(0, 7)).totals,
    inventory, activity
  };
}
