import { productStockMode } from './inventory-cost.js';

export function storeStockView(data, storeId, { empty = false } = {}) {
  if (!empty && (!storeId || !Object.hasOwn(data.stores ?? {}, storeId))) return data;
  const inventory = data.storeInventory?.[storeId] ?? {};
  const overlay = (items, kind) => items.map(item => {
    const entries = inventory[kind] ?? {};
    const balance = Object.hasOwn(entries, item.id) ? entries[item.id] : undefined;
    return {
      ...item, ...(kind === 'products' && { stockMode: productStockMode(item) }),
      stock: balance?.stock ?? 0, unitCost: balance?.unitCost, minimum: balance?.minimum ?? 0,
      stockTracked: Boolean(balance)
    };
  });
  return { ...data, products: overlay(data.products, 'products'), ingredients: overlay(data.ingredients, 'ingredients') };
}

export function commitStoreStock(data, previous, next, storeId) {
  if (!storeId || !Object.hasOwn(data.stores ?? {}, storeId)) return next;
  const inventory = data.storeInventory?.[storeId] ?? {};
  const write = kind => {
    const entries = { ...inventory[kind] };
    for (let i = 0; i < next[kind].length; i++) {
      const item = next[kind][i];
      if (item === previous[kind][i]) continue;
      entries[item.id] = { stock: item.stock, unitCost: item.unitCost, minimum: item.minimum };
    }
    return entries;
  };
  const added = next.movements.slice(0, Math.max(0, next.movements.length - previous.movements.length));
  return {
    products: data.products, ingredients: data.ingredients,
    storeInventory: { ...data.storeInventory, [storeId]: { products: write('products'), ingredients: write('ingredients') } },
    movements: added.length ? [...added.map(movement => ({ ...movement, storeId })), ...data.movements] : data.movements
  };
}

export function storeInventoryRows(data, storeId) {
  return stockRows(storeStockView(data, storeId));
}

export const lowStock = item => item.tracked && item.stock <= item.minimum;

export function stockRows(state) {
  return ['ingredients', 'products'].flatMap(kind => state[kind]
    .filter(item => kind === 'ingredients' || productStockMode(item) === 'unit' && (!item.archivedAt || item.stock > 0))
    .map(({ id, name, stock, minimum, unit, unitCost, unitsPerPack, packsPerBox, stockTracked }) => ({
      kind, id, name, stock, minimum, unit: unit ?? 'un.', unitCost, unitsPerPack, packsPerBox,
      tracked: Boolean(stockTracked)
    })));
}
