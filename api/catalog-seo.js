import { catalogError, catalogOrigin, catalogPage, catalogSitemap, productPage, seoCatalog } from '../server/catalog-seo.js';
import { cloudDatabase, loadShop } from '../server/cloud-store.js';
import { appearanceMode } from '../src/appearance.js';

export default async function catalogSeo(req, res) {
  if (!['GET', 'HEAD'].includes(req.method)) return res.status(405).setHeader('Allow', 'GET, HEAD').end();
  const { view, slug } = req.query ?? {};
  let origin = 'https://cremoo-sorvetes.vercel.app';
  res.setHeader('Cache-Control', 'no-store');
  try {
    origin = catalogOrigin();
    if (view === 'robots') {
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(200).setHeader('Content-Type', 'text/plain; charset=utf-8').send(`User-agent: *\nDisallow: /api/\nSitemap: ${origin}/sitemap.xml\n`);
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (!['catalog', 'product', 'photo', 'sitemap'].includes(view)
      || (['product', 'photo'].includes(view) && (typeof slug !== 'string' || !/^[a-z0-9-]{1,72}--[a-zA-Z0-9_-]{1,64}$/.test(slug)))) {
      return res.status(404).send(catalogError(origin));
    }
    const { data } = await loadShop(cloudDatabase());
    const entries = seoCatalog(data, origin);
    const city = process.env.CREMOO_SEO_CITY?.trim().slice(0, 80);
    const brand = typeof data.settings?.name === 'string' && data.settings.name.trim() ? data.settings.name.trim() : 'MooBerry';
    const mode = appearanceMode(data.settings?.appearanceMode);
    if (view === 'catalog' || view === 'sitemap') {
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
      return view === 'catalog' ? res.status(200).send(catalogPage(origin, entries, city, brand, mode))
        : res.status(200).setHeader('Content-Type', 'application/xml; charset=utf-8').send(catalogSitemap(origin, entries));
    }
    const item = entries.find(entry => entry.slug === slug);
    if (!item) {
      const renamed = entries.find(entry => slug.endsWith('--' + entry.id));
      if (renamed) return res.status(301).setHeader('Location', renamed.path + (view === 'photo' ? '/foto' : '')).end();
      return res.status(404).send(catalogError(origin));
    }
    if (view === 'photo' && !item.imageData) return res.status(404).send(catalogError(origin));
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
    if (view === 'photo') return res.status(200).setHeader('Content-Type', item.imageType).send(Buffer.from(item.imageData, 'base64'));
    return res.status(200).send(productPage(origin, item, city, brand, mode));
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Retry-After', '60');
    if (view === 'sitemap' || view === 'robots') return res.status(503).setHeader('Content-Type', 'text/plain; charset=utf-8').send('Serviço temporariamente indisponível.');
    return res.status(503).setHeader('Content-Type', 'text/html; charset=utf-8').send(catalogError(origin, true));
  }
}
