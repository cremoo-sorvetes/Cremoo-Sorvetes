import { searchText } from './store.js';

const categories = {
  Sorvetes: { type: 'Sorvete', terms: 'sorvete gelado sobremesa' },
  Açaí: { type: 'Açaí', terms: 'acai açaí sobremesa tigela copo' },
  Potes: { type: 'Pote de sorvete', terms: 'pote sorvete sobremesa' },
  Milkshakes: { type: 'Milkshake', terms: 'milkshake milk shake batido sobremesa' },
  Picolés: { type: 'Picolé', terms: 'picole sorvete no palito' },
  Bebidas: { type: 'Bebida', terms: 'bebida' }
};

export const productType = category => Object.hasOwn(categories, category) ? categories[category].type : 'Produto';
const fillerWords = new Set(['a', 'o', 'da', 'de', 'do', 'e', 'no', 'na', 'pelo', 'pela', 'para']);
const normalizedTerms = value => searchText(value).replace(/(\d)\s+(ml|l)\b/g, '$1$2');

export function matchesCatalogSearch(product, query) {
  const terms = normalizedTerms(query).match(/[\p{L}\p{N}]+/gu) ?? [];
  const categoryTerms = Object.hasOwn(categories, product.category) ? categories[product.category].terms : '';
  const text = normalizedTerms([product.name, product.description, product.category, categoryTerms,
    'delivery pedir comprar', ...(product.sizes ?? []).map(size => size.name)].filter(Boolean).join(' '));
  return terms.every(term => fillerWords.has(term) || text.includes(term));
}

export function productSlug(product) {
  const id = String(product.id);
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return null;
  const name = searchText(product.name).replace(/[^a-z0-9]+/g, '-').slice(0, 72).replace(/^-|-$/g, '');
  return `${name || 'produto'}--${id}`;
}
