import { changeShop, cloudDatabase, identity, jsonHandler, loadShop, readGateway, requireStaff, writeGateway } from '../server/cloud-store.js';
import { canOperate } from '../server/terminals.js';
import { notifyProfile } from '../server/shop-signals.js';
import { failure } from '../server/cash-gateway.js';
import { checkResend, resendSettings } from '../server/integrations.js';
import { configureMercado, mercadoGateway, publicMercadoConfig } from '../server/mercado-pago.js';
import { campaigns, marketingEmail } from '../server/marketing.js';
import { marketingCampaignAllowed } from '../src/marketing-preferences.js';
import { isPartnerCode } from '../src/partner-program.js';
import { customerInsights, prepareCoupon } from '../server/promotions.js';
import { campaignDefaults, campaignForCustomer, campaignSettings, marketingOrigin, unsubscribeUser, validateCampaignActivation } from '../server/campaign-delivery.js';
import { limitAction } from '../server/request-limits.js';

const integrations = {
  resend: { id: 'resend', settings: resendSettings, check: checkResend }
};

function visibleSettings(config) {
  if (!config) return null;
  const { key, ...visible } = config;
  return { ...visible, hasKey: Boolean(key) };
}

async function previewMarketing(db, req) {
  if (!['GET', 'POST'].includes(req.method)) throw failure(405, 'Método não permitido.');
  const action = req.body?.action;
  if (action === 'coupon') {
    const coupon = prepareCoupon(req.body);
    if (coupon.customerId) {
      const { data, error } = await db.auth.admin.getUserById(coupon.customerId);
      if (error || !data?.user || data.user.is_anonymous || canOperate(data.user)) throw failure(404, 'Conta de cliente indisponível.');
    }
    await changeShop(db, state => {
      const current = state.coupons?.[coupon.code];
      if (current && (current.customerId !== coupon.customerId || current.segment !== coupon.segment)) {
        throw failure(409, 'Crie outro código para vincular o cupom a um público diferente.');
      }
      return { data: { ...state, coupons: { ...state.coupons, [coupon.code]: coupon } } };
    });
    return { coupon };
  }
  if (action === 'settings') {
    const { data } = await loadShop(db);
    const config = campaignSettings(req.body, data.coupons ?? {});
    await validateCampaignActivation(db, config);
    await writeGateway(db, 'config', 'marketing-campaigns', config);
    return { config };
  }
  const origin = marketingOrigin();
  const config = await readGateway(db, 'config', 'marketing-campaigns') ?? campaignDefaults;
  const { template, customerId } = req.body ?? {};
  if (!customerId) return { config, lastRun: await readGateway(db, 'config', 'marketing-last-run'),
    templates: Object.keys(campaigns).map(id => marketingEmail(id, { origin })) };
  if (!isPartnerCode(customerId) || (template && !Object.hasOwn(campaigns, template))) throw failure(422, 'Confira o cliente e a campanha.');
  const [{ data: { user } = {}, error }, { data }] = await Promise.all([db.auth.admin.getUserById(customerId), loadShop(db)]);
  if (error || !user || user.is_anonymous || canOperate(user)) throw failure(404, 'Cliente indisponível.');
  if (!marketingCampaignAllowed(user.user_metadata?.marketing) || !user.email_confirmed_at) {
    throw failure(409, 'O cliente ainda não confirmou o e-mail ou a adesão a sugestões personalizadas.');
  }
  const insight = customerInsights(data, customerId);
  const { email } = campaignForCustomer(data, user, config, { ...insight, campaign: template }, origin);
  return { email, suggested: insight.segment, purchases: { count: insight.profile.count, days: insight.profile.days, interval: insight.profile.interval } };
}

const handleIntegration = jsonHandler(async req => {
  const db = cloudDatabase();
  const user = await identity(db, req);
  requireStaff(user);
  if (req.method === 'POST') await limitAction(db, req, 'integrations', { userId: user.id, limit: 20 });
  const provider = req.query?.provider;
  if (provider === 'marketing') return previewMarketing(db, req);
  if (provider === mercadoGateway) {
    if (!['GET', 'POST'].includes(req.method)) throw failure(405, 'Método não permitido.');
    const [online, point] = await Promise.all(['online', 'point'].map(channel => readGateway(db, 'config', mercadoGateway + '-' + channel)));
    const current = { online, point };
    if (req.method === 'GET') return { config: publicMercadoConfig(current) };
    const channel = req.body?.channel;
    const next = await configureMercado(req.body ?? {}, current);
    if (current[channel]?.account && current[channel].account !== next[channel].account) {
      const { data } = await loadShop(db);
      if (data.orders.some(order => channel === 'point' ? ['starting', 'pending'].includes(order.pointPayment?.state)
        : ['new', 'starting', 'pending'].includes(order.onlinePayment?.state))) {
        throw failure(409, 'Concilie as cobranças em andamento antes de trocar a conta.');
      }
    }
    await writeGateway(db, 'config', mercadoGateway + '-' + channel, next[channel]);
    return { config: publicMercadoConfig(next) };
  }
  if (typeof provider !== 'string' || !Object.hasOwn(integrations, provider)) throw failure(404, 'Integração não encontrada.');
  if (!['GET', 'POST'].includes(req.method)) throw failure(405, 'Método não permitido.');

  const integration = integrations[provider];
  const saved = await readGateway(db, 'config', integration.id);
  if (req.method === 'GET') return { config: visibleSettings(saved) };

  const next = integration.settings(req.body ?? {}, saved);
  const testId = await integration.check(next);
  const record = { ...next, checkedAt: new Date().toISOString(), ...(testId && { testId }) };
  await writeGateway(db, 'config', integration.id, record);
  return { config: visibleSettings(record) };
});

export default async function integrationHandler(req, res) {
  if (req.query?.provider !== 'marketing-unsubscribe') return handleIntegration(req, res);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  try {
    if (!['GET', 'POST'].includes(req.method)) throw failure(405, 'Método não permitido.');
    const id = unsubscribeUser(req.query.token);
    if (req.method === 'POST') {
      const db = cloudDatabase();
      await limitAction(db, req, 'marketing-optout', { userId: id, limit: 10 });
      const { data, error } = await db.auth.admin.getUserById(id);
      if (error && error.status !== 404) throw failure(503, 'Tente novamente em instantes.');
      if (data?.user && !canOperate(data.user) && data.user.user_metadata?.marketing?.subscribed === true) {
        const result = await db.auth.admin.updateUserById(id, { user_metadata: { marketing: { subscribed: false } } });
        if (result.error) throw failure(503, 'Tente novamente em instantes.');
        await notifyProfile(db, id);
      }
    }
    const message = req.method === 'POST' ? '<p>Você saiu da lista de marketing da MooBerry.</p>'
      : '<p>Confirme abaixo para sair da lista de marketing da MooBerry.</p><form method="post"><button>Confirmar descadastro</button></form>';
    return res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(
      '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>Preferências MooBerry</title><body style="background:#f8e6f5;color:#3e2348;font:18px system-ui;padding:24px">' +
      '<main style="margin:40px auto;max-width:460px"><h1>Descadastro de e-mail</h1>' + message + '</main></body></html>');
  } catch (error) {
    if (error.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
    return res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível concluir o descadastro.' });
  }
}
