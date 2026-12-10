import { isDeepStrictEqual } from 'node:util';
import { cloudDatabase, loadShop, changeShop } from '../server/cloud-store.js';
import { brandText } from '../src/brand.js';

const kinderId = '20955a67-2f7f-4531-a88c-e4fae09c0934';
const rename = (item, fields) => {
  const copy = { ...item };
  for (const field of fields) {
    if (typeof item[field] === 'string') copy[field] = brandText(item[field]);
  }
  return copy;
};

function rebrand(current) {
  const settings = rename(current.settings, ['name', 'unit']);
  const products = current.products.map(item => {
    const product = rename(item, ['name', 'description', 'preparation']);
    if (item.id === kinderId && !item.photo) product.photo = '/art/cardapio/super-kinder.webp';
    return product;
  });
  const addons = current.addons.map(item => rename(item, ['name', 'description']));
  const ingredients = current.ingredients.map(item => rename(item, ['name']));
  const summary = {
    storeName: settings.name,
    updatedCatalogItems: [products, addons, ingredients].reduce((total, items, index) => {
      const previous = [current.products, current.addons, current.ingredients][index];
      return total + items.filter((item, position) => !isDeepStrictEqual(item, previous[position])).length;
    }, 0)
  };
  const changed = summary.updatedCatalogItems || !isDeepStrictEqual(settings, current.settings);
  return { ...(changed && { data: { ...current, settings, products, addons, ingredients } }), summary };
}

const db = cloudDatabase();
const { summary } = process.argv.includes('--apply')
  ? await changeShop(db, rebrand)
  : rebrand((await loadShop(db)).data);
console.log(JSON.stringify(summary));
