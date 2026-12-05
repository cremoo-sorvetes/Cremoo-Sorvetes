export const paidAddonCollection = 'Adicionais pagos';
export const defaultAddonPrice = 250;

const positivePrice = value => Number.isSafeInteger(value) && value > 0;

export function paidAddonPrice(addon) {
  return positivePrice(addon.retailPrice) ? addon.retailPrice : positivePrice(addon.price) ? addon.price : defaultAddonPrice;
}

export function paidAddonProducts(data) {
  const enabled = !data.hiddenPosCollections?.includes(paidAddonCollection);
  const allowed = data.fiscalAddonIds && new Set(data.fiscalAddonIds);
  const photos = data.paidAddons && new Map(data.addons.map(addon => [addon.id, addon.photo]));
  return (data.paidAddons ?? retailCatalog(data)).map(product => ({
    ...product, ...(photos && { photo: photos.get(product.standaloneAddonId) }),
    active: enabled && product.active && (!allowed || allowed.has(product.id))
  }));
}

function retailCatalog(data) {
  const linked = new Set(data.products.filter(product => product.active).flatMap(product => product.addonIds ?? []));
  const groups = new Map();
  for (const addon of data.addons) {
    const ingredients = addon.recipe?.length
      ? addon.recipe.map(row => [row.ingredientId, row.qty]).sort()
      : [...(addon.ingredientIds ?? [])].sort();
    const key = ingredients.length ? JSON.stringify([addon.name.toLowerCase().trim(), ingredients]) : addon.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(addon);
  }
  const active = addon => addon.active && linked.has(addon.id);
  const nameCounts = new Map();
  for (const group of groups.values()) {
    const addon = group.find(active);
    if (addon) nameCounts.set(addon.name, (nameCounts.get(addon.name) ?? 0) + 1);
  }
  const ingredientNames = new Map((data.ingredients ?? []).map(item => [item.id, item.name]));
  return [...groups.values()].flatMap(group => {
    const candidates = group.filter(active);
    const featured = candidates.sort((a, b) =>
      Number(positivePrice(b.retailPrice)) - Number(positivePrice(a.retailPrice)) ||
      Number(positivePrice(b.price)) - Number(positivePrice(a.price)) || a.id.localeCompare(b.id))[0];
    return group.map(addon => {
      const singleIngredient = addon.recipe?.length ? addon.recipe[0]?.ingredientId : addon.ingredientIds?.[0];
      const flavorBase = ingredientNames.get(singleIngredient)?.startsWith('Base de sorvete ·');
      const name = nameCounts.get(addon.name) > 1 && flavorBase ? 'Sorvete de ' + addon.name.toLowerCase() : addon.name;
      return {
        id: 'addon-sale:' + addon.id, standaloneAddonId: addon.id, category: paidAddonCollection, name, photo: addon.photo,
        price: paidAddonPrice(addon), recipe: addon.recipe, stockMode: 'recipe', stock: addon.stock ?? null,
        linkedAddonIds: candidates.map(item => item.id), active: featured === addon
      };
    });
  });
}
