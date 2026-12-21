import { productSlug, productType } from '../src/catalog-discovery.js';
import { availableStock } from '../src/recipe-stock.js';
import { money } from '../src/store.js';
import { storeStockView } from '../src/store-inventory.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const xml = value => escape(value).replaceAll('&#39;', '&apos;');
const clean = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
const sentence = (value, limit) => value.length <= limit ? value : `${value.slice(0, limit).replace(/\s+\S*$/, '')}…`;
const locationLabel = city => city ? ` em ${city}` : '';
const appPath = '/#/delivery';
const lowestPrice = item => Math.min(...item.offers.map(offer => offer.price));
const priceLabel = item => `${item.offers.length > 1 ? 'A partir de ' : ''}${money(lowestPrice(item))}`;

export function catalogOrigin(env = process.env) {
  const url = URL.parse(env.CREMOO_PUBLIC_URL || `https://${env.VERCEL_PROJECT_PRODUCTION_URL || 'cremoo-sorvetes.vercel.app'}`);
  if (url?.protocol !== 'https:' || url.username || url.password) throw new Error('URL pública inválida.');
  return url.origin;
}

function imageFor(value, origin, path) {
  if (typeof value !== 'string' || !value) return {};
  const embedded = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (embedded && embedded[2].length <= 1_400_000) return { image: origin + path + '/foto', imageType: embedded[1], imageData: embedded[2] };
  if (!value.startsWith('/') && !/^https:\/\//i.test(value)) return {};
  const url = URL.parse(value, origin);
  return url?.protocol === 'https:' && !url.username && !url.password ? { image: url.href } : {};
}

export function seoCatalog(shop, origin) {
  const stores = Object.values(shop.stores ?? {});
  const inventories = stores.length ? stores.filter(store => store.deliveryOpen !== false).map(store => storeStockView(shop, store.id)) : [shop];
  return shop.products.flatMap(product => {
    if (product.active !== true || !clean(product.name) || shop.hiddenPosCollections?.includes(product.category)) return [];
    const slug = productSlug(product);
    if (!slug) return [];
    const path = '/produto/' + slug;
    const sizes = product.sizes?.length ? product.sizes : [null];
    const offers = sizes.flatMap(size => {
      const price = size?.price ?? product.price;
      const available = shop.settings?.deliveryOpen !== false && inventories.some(inventory => availableStock(inventory, product, [], size) > 0);
      return Number.isSafeInteger(price) && price > 0 ? [{ name: clean(size?.name), price, available }] : [];
    });
    if (!offers.length) return [];
    return [{ slug, id: String(product.id), path, name: clean(product.name), description: clean(product.description),
      category: clean(product.category), type: productType(product.category), offers,
      ...imageFor(product.photo || sizes.find(size => size?.photo)?.photo, origin, path) }];
  }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export function catalogSitemap(origin, entries) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/cardapio', ...entries.map(item => item.path)].map(path => `  <url><loc>${xml(origin + path)}</loc></url>`).join('\n')}\n</urlset>`;
}

function page({ title, description, canonical, origin, image, body, data, index = true, mode = 'current' }) {
  const imageUrl = image || origin + '/art/mooberry/social.jpg';
  return `<!doctype html><html lang="pt-BR" data-ui-mode="${mode}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title><meta name="description" content="${escape(description)}">
${canonical ? `<link rel="canonical" href="${escape(canonical)}"><meta property="og:url" content="${escape(canonical)}">` : ''}
${index ? '' : '<meta name="robots" content="noindex">'}
<meta property="og:type" content="website"><meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}"><meta property="og:image" content="${escape(imageUrl)}">
<meta name="twitter:card" content="summary_large_image"><link rel="icon" href="/mooberry-32.png"><link rel="stylesheet" href="/catalogo.css"><script type="module" src="/ui-mode.js"></script>
${data ? `<script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>` : ''}</head>
<body><header><div class="wrap"><a href="/cardapio"><img src="/art/mooberry/logo.png" width="144" height="48" alt="MooBerry"></a><a class="button secondary" href="${appPath}">Abrir delivery</a></div></header><main class="wrap">${body}</main></body></html>`;
}

export function catalogPage(origin, entries, city, brand, mode) {
  const place = locationLabel(city);
  const title = `Cardápio e delivery${place} | ${brand}`;
  const names = [...new Set(entries.map(item => item.category).filter(Boolean))].join(', ');
  const description = sentence(`${names ? names + ' no cardápio' : 'Confira o cardápio'} da ${brand}. Veja preços, tamanhos e peça pelo delivery${place}.`, 156);
  const cards = entries.map(item => `<article>
${item.image ? `<img src="${escape(item.image)}" alt="${escape(item.name)}" width="480" height="320" loading="lazy">` : ''}
<div><small>${escape(item.category)}</small><h2><a href="${item.path}">${escape(item.name)}</a></h2><p>${escape(priceLabel(item))}</p></div></article>`).join('');
  return page({ title, description, origin, canonical: origin + '/cardapio', mode,
    body: `<h1>Cardápio ${escape(brand)}</h1><p>${escape(description)}</p>${cards ? `<div class="products">${cards}</div>` : '<p>O cardápio está vazio no momento.</p>'}`,
    data: { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: entries.map((item, index) => ({ '@type': 'ListItem', position: index + 1, url: origin + item.path })) } });
}

export function productPage(origin, item, city, brand, mode) {
  const canonical = origin + item.path;
  const available = item.offers.some(offer => offer.available);
  const place = locationLabel(city);
  const type = item.type === 'Produto' || item.name.toLowerCase().includes(item.type.toLowerCase()) ? '' : ` · ${item.type}`;
  const title = `${sentence(item.name, 65)}${type} delivery${place} | ${brand}`;
  const description = sentence([`${available ? 'Peça' : 'Confira'} ${item.name} no delivery${place} da ${brand}.`, item.description,
    `${priceLabel(item)}.`].filter(Boolean).join(' '), 156);
  const openProduct = `/?produto=${encodeURIComponent(item.id)}#/delivery`;
  const prices = item.offers.map(offer => `<li>${offer.name ? `<span>${escape(offer.name)}</span>` : ''}<strong>${escape(money(offer.price))}</strong>${offer.available ? '' : '<small>Esgotado</small>'}</li>`).join('');
  const single = item.offers.length === 1;
  const offers = { '@type': single ? 'Offer' : 'AggregateOffer', url: canonical, priceCurrency: 'BRL',
    availability: 'https://schema.org/' + (available ? 'InStock' : 'OutOfStock'),
    ...(single ? { price: (item.offers[0].price / 100).toFixed(2) } : {
      lowPrice: (lowestPrice(item) / 100).toFixed(2),
      highPrice: (Math.max(...item.offers.map(offer => offer.price)) / 100).toFixed(2), offerCount: item.offers.length
    }) };
  return page({ title, description, origin, canonical, image: item.image, mode,
    body: `<a href="/cardapio">Voltar ao cardápio</a><section class="product">${item.image ? `<img class="product-image" src="${escape(item.image)}" alt="${escape(item.name)}" width="480" height="320">` : ''}<div><small>${escape(item.category)}</small><h1>${escape(item.name)}</h1><p>${escape(item.description || `${item.type} do cardápio da ${brand}${place}.`)}</p><ul class="prices">${prices}</ul>${available ? `<a class="button" href="${openProduct}">Pedir no delivery</a>` : '<p>Indisponível no momento.</p>'}</div></section>`,
    data: { '@context': 'https://schema.org', '@type': 'Product', name: item.name, description, category: item.category,
      brand: { '@type': 'Brand', name: brand }, ...(item.image && { image: [item.image] }), offers } });
}

export function catalogError(origin, unavailable = false) {
  const title = unavailable ? 'Cardápio temporariamente indisponível' : 'Produto não encontrado';
  return page({ title, description: title, origin, index: false,
    body: `<h1>${title}</h1><a class="button" href="/cardapio">Voltar ao cardápio</a>` });
}
