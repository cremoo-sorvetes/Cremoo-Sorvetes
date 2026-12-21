import { cashDate, summarizeCashMonth } from '../src/cash-closing.js';
import { cashBalance } from '../src/pos-operations.js';
import { storeInventoryRows } from '../src/store-inventory.js';
import { visibleToStore } from '../src/store.js';
import { productStockMode } from '../src/inventory-cost.js';

const countsAsSale = order => visibleToStore(order)
  && (order.channel === 'PDV' ? order.status === 'Concluído' : !['Cancelado', 'Cancelada'].includes(order.status));

export function storeDirectory(data, today) {
  const totals = new Map();
  for (const order of data.orders) {
    if (!order.storeId || !countsAsSale(order) || cashDate(order.created) !== today) continue;
    const current = totals.get(order.storeId) ?? { sales: 0, salesCount: 0 };
    current.sales += order.total;
    current.salesCount++;
    totals.set(order.storeId, current);
  }
  const ingredients = new Set(data.ingredients.map(item => item.id));
  const ready = new Map(data.products.filter(item => productStockMode(item) === 'unit').map(item => [item.id, item]));
  return Object.values(data.stores).map(store => {
    const balance = data.storeInventory[store.id];
    const lowIngredients = Object.entries(balance?.ingredients ?? {}).filter(([id, item]) => ingredients.has(id) && item.stock <= item.minimum);
    const lowProducts = Object.entries(balance?.products ?? {}).filter(([id, item]) => ready.has(id)
      && (!ready.get(id).archivedAt || item.stock > 0) && item.stock <= item.minimum);
    return { ...store, ...(totals.get(store.id) ?? { sales: 0, salesCount: 0 }),
      cashOpen: Boolean(data.storeShifts[store.id]), lowStock: lowIngredients.length + lowProducts.length };
  });
}

export function storeDashboard(data, store, today) {
  const shift = data.storeShifts[store.id] ?? null;
  const orders = data.orders.filter(order => order.storeId === store.id);
  const operations = data.cashOperations.filter(operation => operation.storeId === store.id);
  const closings = data.shifts.filter(item => item.storeId === store.id);
  const dailyClosings = closings.filter(item => (item.businessDay ?? cashDate(item.closed)) === today);
  const recentClosings = [...closings].sort((a, b) => b.closed.localeCompare(a.closed)).slice(0, 10);
  const sales = orders.filter(order => countsAsSale(order) && cashDate(order.created) === today);
  const terminalSales = Object.create(null);
  for (const order of sales) {
    if (order.channel !== 'PDV' || !order.terminalId) continue;
    const totals = terminalSales[order.terminalId] ??= { count: 0, amount: 0 };
    totals.count++;
    totals.amount += order.total;
  }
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
    inventory, activity, terminalSales
  };
}
