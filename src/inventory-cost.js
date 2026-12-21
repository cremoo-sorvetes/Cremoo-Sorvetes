export const hasCost = value => Number.isFinite(value) && value >= 0;

export function productStockMode(product) {
  return product.stockMode ?? (product.stock > 0 || hasCost(product.unitCost) ? 'unit' : 'recipe');
}

export function packageUnits(item, format) {
  if (format === 'unit') return 1;
  if (item?.unit !== 'un.' || !Number.isSafeInteger(item.unitsPerPack) || item.unitsPerPack < 1) return null;
  if (format === 'pack') return item.unitsPerPack;
  if (format !== 'box' || !Number.isSafeInteger(item.packsPerBox) || item.packsPerBox < 1) return null;
  const units = item.unitsPerPack * item.packsPerBox;
  return Number.isSafeInteger(units) ? units : null;
}

export function unpackStock(item) {
  const perPack = packageUnits(item, 'pack');
  if (!perPack) return null;
  const perBox = packageUnits(item, 'box');
  const boxes = perBox ? Math.floor(item.stock / perBox) : 0;
  const rest = perBox ? item.stock % perBox : item.stock;
  return { boxes, packs: Math.floor(rest / perPack), units: rest % perPack };
}

// Values are in centavos. Keep fractional cents in the weighted average.
export function receiveUnits(product, qty, unitCost) {
  const stock = product.stock + qty;
  if (!hasCost(unitCost)) return { ...product, stock };
  const available = Math.max(0, product.stock);
  const previous = hasCost(product.unitCost) ? product.unitCost : unitCost;
  return { ...product, stock, unitCost: (available * previous + qty * unitCost) / (available + qty) };
}

export function registerStockEntry(data, { productId, ingredientId, qty, format = 'unit', totalCost, supplierId, note }, now = new Date()) {
  const field = ingredientId ? 'ingredients' : 'products';
  const product = data[field].find(item => item.id === (ingredientId ?? productId));
  if (!product || (!ingredientId && productStockMode(product) !== 'unit')) return { error: 'Selecione um item do estoque.' };
  const multiplier = packageUnits(product, format);
  if (multiplier === null) return { error: 'Configure a embalagem antes de dar entrada neste formato.' };
  const units = qty * multiplier;
  if (!Number.isSafeInteger(qty) || qty < 1 || !Number.isSafeInteger(units) || !Number.isSafeInteger(product.stock + units)) return { error: 'Informe uma quantidade inteira maior que zero.' };
  if (!Number.isSafeInteger(totalCost) || totalCost < 0) return { error: 'Informe um custo total válido.' };
  const supplier = data.suppliers.find(item => item.id === supplierId);
  const unitCost = totalCost / units;
  const movement = {
    id: crypto.randomUUID(), ...(ingredientId ? { ingredientId, unit: product.unit } : { productId }),
    product: product.name, qty: units, totalCost, unitCost,
    ...(format !== 'unit' && { packaging: { format, qty, multiplier } }),
    note: [note || 'Entrada de estoque', supplier?.name].filter(Boolean).join(' · '), created: now.toISOString()
  };
  return { data: {
    ...data, [field]: data[field].map(item => item === product
      ? receiveUnits(ingredientId ? item : { ...item, stockMode: 'unit' }, units, unitCost) : item),
    movements: [movement, ...data.movements]
  } };
}

export function registerIngredientWithdrawal(data, { ingredientId, qty, note }, now = new Date()) {
  const item = data.ingredients.find(ingredient => ingredient.id === ingredientId);
  if (!item || !Number.isSafeInteger(qty) || qty < 1 || !note.trim()) return { error: 'Informe a quantidade e o motivo da baixa.' };
  if (qty > item.stock) return { error: 'A baixa excede o saldo atual do insumo.' };
  const movement = {
    id: crypto.randomUUID(), ingredientId, product: item.name, unit: item.unit, qty: -qty,
    note: `Baixa manual · ${note.trim()}`, created: now.toISOString()
  };
  return { data: {
    ...data, ingredients: data.ingredients.map(ingredient => ingredient === item ? { ...item, stock: item.stock - qty } : ingredient),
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
