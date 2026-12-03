export const hasCost = value => Number.isFinite(value) && value >= 0;

// Values are in centavos. Keep fractional cents in the weighted average.
export function receiveUnits(product, qty, unitCost) {
  const stock = product.stock + qty;
  if (!hasCost(unitCost)) return { ...product, stock };
  const previous = hasCost(product.unitCost) ? product.unitCost : unitCost;
  return { ...product, stock, unitCost: (product.stock * previous + qty * unitCost) / stock };
}

export function registerStockEntry(data, { productId, ingredientId, qty, totalCost, supplierId, note }, now = new Date()) {
  const field = ingredientId ? 'ingredients' : 'products';
  const product = data[field].find(item => item.id === (ingredientId ?? productId));
  if (!product || (!ingredientId && product.stockMode === 'recipe')) return { error: 'Selecione um item do estoque.' };
  if (!Number.isSafeInteger(qty) || qty < 1 || !Number.isSafeInteger(product.stock + qty)) return { error: 'Informe uma quantidade inteira maior que zero.' };
  if (!Number.isSafeInteger(totalCost) || totalCost < 0) return { error: 'Informe um custo total válido.' };
  const supplier = data.suppliers.find(item => item.id === supplierId);
  const unitCost = totalCost / qty;
  const movement = {
    id: crypto.randomUUID(), ...(ingredientId ? { ingredientId, unit: product.unit } : { productId }),
    product: product.name, qty, totalCost, unitCost,
    note: [note || 'Entrada de estoque', supplier?.name].filter(Boolean).join(' · '), created: now.toISOString()
  };
  return { data: {
    ...data, [field]: data[field].map(item => item === product ? receiveUnits(item, qty, unitCost) : item),
    movements: [movement, ...data.movements]
  } };
}

export function summarizeProductProfit(orders) {
  const products = new Map();
  for (const order of orders) {
    if (order.channel === 'PDV' ? order.status !== 'Concluído'
      : order.channel !== 'Delivery' || (order.onlinePayment && order.onlinePayment.state !== 'paid') || ['Cancelado', 'Cancelada'].includes(order.status)) continue;
    const gross = order.items.reduce((sum, item) => sum + item.qty * item.price, 0);
    const net = Math.max(0, gross - (order.discount ?? 0));
    let accumulated = 0;
    for (const item of order.items) {
      const key = item.id ?? item.name;
      const product = products.get(key) ?? { key, name: item.name, quantity: 0, costedQuantity: 0, revenue: 0, costedRevenue: 0, cost: 0 };
      const before = accumulated;
      accumulated += item.qty * item.price;
      const revenue = gross ? Math.round(accumulated * net / gross) - Math.round(before * net / gross) : 0;
      product.quantity += item.qty;
      product.revenue += revenue;
      if (hasCost(item.unitCost)) {
        product.costedQuantity += item.qty;
        product.costedRevenue += revenue;
        product.cost += item.unitCost * item.qty;
      }
      products.set(key, product);
    }
  }
  return [...products.values()].map(product => {
    const profit = product.costedQuantity ? product.costedRevenue - product.cost : null;
    return {
      ...product, profit,
      averageProfit: profit === null ? null : profit / product.costedQuantity
    };
  }).sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name, 'pt-BR'));
}
