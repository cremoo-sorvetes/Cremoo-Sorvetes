import { cloudDatabase, identity, isStaff, jsonHandler, loadShop, readGateway, requireStaff, writeGateway } from '../server/cloud-store.js';
import { failure } from '../server/cash-gateway.js';
import { checkResend, checkStone, resendSettings, stoneSettings } from '../server/integrations.js';
import { campaigns, learnPurchases, marketingEmail, selectCampaign } from '../server/marketing.js';
import { marketingPreferences } from '../src/marketing-preferences.js';
import { isPartnerCode } from '../src/partner-program.js';

const integrations = {
  stone: { id: 'stone-connect', settings: stoneSettings, check: checkStone },
  resend: { id: 'resend', settings: resendSettings, check: checkResend }
};

function visibleSettings(config) {
  if (!config) return null;
  const { key, ...visible } = config;
  return { ...visible, hasKey: Boolean(key) };
}

async function previewMarketing(db, req) {
  if (!['GET', 'POST'].includes(req.method)) throw failure(405, 'Método não permitido.');
  const base = process.env.CREMOO_PUBLIC_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL && 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL);
  const origin = URL.parse(base ?? '');
  if (origin?.protocol !== 'https:' || origin.username || origin.password) throw failure(503, 'Configure a origem HTTPS da loja para visualizar os e-mails.');
  const { template, customerId } = req.body ?? {};
  if (!customerId) return { templates: Object.keys(campaigns).map(id => marketingEmail(id, { origin })) };
  if (!isPartnerCode(customerId) || (template && !Object.hasOwn(campaigns, template))) throw failure(422, 'Confira o cliente e a campanha.');
  const [{ data: { user } = {}, error }, { data }] = await Promise.all([db.auth.admin.getUserById(customerId), loadShop(db)]);
  if (error || !user || user.is_anonymous || isStaff(user)) throw failure(404, 'Cliente indisponível.');
  const profile = marketingPreferences(user.user_metadata?.marketing);
  if (!profile.subscribed || !user.email_confirmed_at) throw failure(409, 'O cliente ainda não confirmou o e-mail ou a adesão ao marketing.');
  const purchases = learnPurchases(data.orders, customerId);
  const favorite = data.products.find(product => product.id === purchases.favoriteId && product.active)?.name;
  const suggested = selectCampaign({ ...purchases, favoriteId: favorite ? purchases.favoriteId : null });
  const email = marketingEmail(template || suggested, { name: user.user_metadata?.name, profile, favorite, origin });
  return { email, suggested, purchases: { count: purchases.count, days: purchases.days, interval: purchases.interval } };
}

export default jsonHandler(async req => {
  const db = cloudDatabase();
  requireStaff(await identity(db, req));
  const provider = req.query?.provider;
  if (provider === 'marketing') return previewMarketing(db, req);
  if (typeof provider !== 'string' || !Object.hasOwn(integrations, provider)) throw failure(404, 'Integração não encontrada.');
  if (!['GET', 'POST'].includes(req.method)) throw failure(405, 'Método não permitido.');

  const integration = integrations[provider];
  const saved = await readGateway(db, 'config', integration.id);
  if (req.method === 'GET') return { config: visibleSettings(saved) };

  const next = integration.settings(req.body ?? {}, saved);
  const testId = await integration.check(next);
  const record = { ...next, checkedAt: new Date().toISOString(), ...(testId && { testId }) };
  if (provider === 'stone') await writeGateway(db, 'config', 'stone-checkout-' + record.mode, { mode: record.mode, key: record.key });
  await writeGateway(db, 'config', integration.id, record);
  return { config: visibleSettings(record) };
});
