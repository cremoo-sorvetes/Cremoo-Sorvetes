import { hasCost, productStockMode, receiveUnits } from './inventory-cost.js';

export const ingredientUnits = ['ml', 'g', 'un.'];

export function productRecipe(product, size) {
  return size?.recipe?.length ? size.recipe : product.recipe ?? [];
}

function usesForItem(data, product, size, addons) {
  const recipe = productRecipe(product, size);
  const assembled = productStockMode(product) === 'recipe';
  const uses = assembled ? [] : [{ kind: 'products', id: product.id, qty: 1,
    unitCost: data.products.find(item => item.id === product.id)?.unitCost }];
  for (const { ingredientId, qty } of [...(assembled ? recipe : []), ...addons.flatMap(addon => addon.recipe ?? [])]) {
    const ingredient = data.ingredients?.find(item => item.id === ingredientId);
    if (!ingredient || !Number.isSafeInteger(qty) || qty < 1) return null;
    uses.push({ kind: 'ingredients', id: ingredientId, qty, unitCost: ingredient.unitCost });
  }
  return uses;
}

function usesForLine(data, line) {
  const size = line.sizes?.find(item => item.id === line.sizeId);
  const addons = (line.addonIds ?? []).map(id => data.addons.find(item => item.id === id)).filter(Boolean);
  return usesForItem(data, line, size, addons);
}

function totalUses(entries) {
  const total = new Map();
  for (const { uses, qty } of entries) {
    for (const use of uses ?? []) {
      const key = `${use.kind}:${use.id}`;
      const existing = total.get(key);
      total.set(key, { ...use, qty: (existing?.qty ?? 0) + use.qty * qty });
    }
  }
  return total;
}

export function stockPlan(data, lines, { allowShortage = false } = {}) {
  const entries = lines.map(line => ({ uses: usesForLine(data, line), qty: line.qty }));
  if (entries.some(entry => !entry.uses || !Number.isSafeInteger(entry.qty) || entry.qty < 1)) return null;
  for (const use of totalUses(entries).values()) {
    const item = data[use.kind].find(item => item.id === use.id);
    if (!item || !Number.isSafeInteger(use.qty) || !Number.isSafeInteger(item.stock - use.qty)
      || !allowShortage && use.qty > item.stock) return null;
  }
  return entries;
}

export function lastStockUses(item) {
  return item.stockUses ?? [{ kind: 'products', id: item.id, qty: 1, unitCost: item.unitCost }];
}

export function stockCost(line, uses) {
  const size = line.sizes?.find(item => item.id === line.sizeId);
  const tracksBase = productStockMode(line) === 'unit' || productRecipe(line, size).length > 0;
  if (tracksBase && uses.every(use => hasCost(use.unitCost))) return uses.reduce((sum, use) => sum + use.qty * use.unitCost, 0);
}

export function applyStockUses(data, entries, direction, note, created) {
  let { products, ingredients = [] } = data;
  const movements = [];
  for (const use of totalUses(entries).values()) {
    const list = use.kind === 'products' ? products : ingredients;
    const item = list.find(item => item.id === use.id);
    if (!item) continue;
    const qty = direction * use.qty;
    const updated = list.map(entry => {
      if (entry !== item) return entry;
      const stocked = use.kind === 'products' && !entry.stockMode ? { ...entry, stockMode: 'unit' } : entry;
      return direction > 0 ? receiveUnits(stocked, qty, use.unitCost) : { ...stocked, stock: stocked.stock + qty };
    });
    if (use.kind === 'products') products = updated;
    else ingredients = updated;
    movements.push({
      id: crypto.randomUUID(), product: item.name, qty, unit: item.unit ?? 'un.', note, created,
      ...(use.kind === 'ingredients' ? { ingredientId: use.id } : { productId: use.id })
    });
  }
  return { products, ingredients, movements: [...movements, ...data.movements] };
}

function availableFromUses(data, uses, reserved) {
  if (!uses) return 0;
  return Math.max(0, Math.min(...Array.from(totalUses([{ uses, qty: 1 }]), ([key, use]) => {
    const stock = data[use.kind].find(item => item.id === use.id)?.stock ?? 0;
    return Math.floor((stock - (reserved.get(key)?.qty ?? 0)) / use.qty);
  })));
}

function publicAvailability(data, product, held, size, addons) {
  const count = predicate => held.reduce((sum, line) => sum + (predicate(line) ? line.qty : 0), 0);
  const sameProduct = line => line.id === product.id;
  const addonRemaining = (addon, ids = [addon?.id]) => Number.isFinite(addon?.stock) ? addon.stock - held.reduce((sum, line) =>
    sum + line.qty * (Number(ids.includes(line.standaloneAddonId)) + (line.addonIds ?? []).filter(id => ids.includes(id)).length), 0) : Infinity;
  if (product.standaloneAddonId) {
    const addon = data.addons.find(item => item.id === product.standaloneAddonId);
    return Math.max(0, addonRemaining(addon, product.linkedAddonIds?.length ? product.linkedAddonIds : undefined));
  }
  const stock = product.stockMode === 'recipe' && size ? size.stock : product.stock;
  const base = stock === null ? Infinity : (stock ?? 0) - count(line =>
    sameProduct(line) && (product.stockMode !== 'recipe' || !size || line.sizeId === size.id));
  return Math.max(0, Math.min(base, ...addons.map(addon => {
    const equivalent = data.paidAddons?.find(item => item.active && item.linkedAddonIds.includes(addon.id));
    return addonRemaining(addon, equivalent?.linkedAddonIds);
  })));
}

export function availableStock(data, product, held = [], size, addons = []) {
  const choices = size === undefined && product.sizes?.length ? product.sizes : [size];
  const reserved = data.ingredients === null ? null : totalUses(held.map(line => ({ uses: usesForLine(data, line), qty: line.qty })));
  return Math.max(...choices.map(choice => reserved
    ? availableFromUses(data, usesForItem(data, product, choice, addons), reserved)
    : publicAvailability(data, product, held, choice, addons)));
}

export function availableLineStock(data, line, held = []) {
  const size = line.sizes?.find(item => item.id === line.sizeId) ?? null;
  const addons = data.addons.filter(item => line.addonIds?.includes(item.id));
  return availableStock(data, line, held, size, addons);
}

export function availableAddonStock(data, addon) {
  if (!addon.recipe?.length) return undefined;
  return availableFromUses(data, usesForItem(data, { stockMode: 'recipe', recipe: addon.recipe }, null, []), new Map());
}

export function saleAvailability(data, product) {
  if (!product.active) return { stock: 0, label: 'Oculto', detail: 'Ative a opção de exibir o produto no cadastro.' };
  const stock = availableStock(data, product);
  if (stock) return { stock, label: 'À venda', ...(stock === Infinity && { detail: 'Os tamanhos sem insumo vinculado ficam disponíveis para venda com baixa manual.' }) };
  if (productStockMode(product) === 'unit') return { stock, label: 'Sem unidades', detail: 'Registre uma entrada em Estoque → Itens prontos.' };
  const options = product.sizes?.length ? product.sizes : [null];
  const recipes = options.map(size => ({ size, rows: productRecipe(product, size) })).filter(({ rows }) => rows.length);
  const shortages = recipes.map(({ size, rows }) => ({
    name: size?.name,
    items: rows.flatMap(row => {
      const ingredient = data.ingredients.find(item => item.id === row.ingredientId);
      return !ingredient || ingredient.stock < row.qty
        ? [{ name: ingredient?.name ?? 'Insumo não disponível', stock: ingredient?.stock ?? 0, unit: ingredient?.unit, required: row.qty }]
        : [];
    })
  })).filter(({ items }) => items.length);
  return { stock, label: 'Faltam insumos', detail: 'Registre a entrada dos insumos necessários para liberar a venda.', shortages };
}
