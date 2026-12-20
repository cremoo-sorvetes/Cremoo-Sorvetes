import { createHmac, timingSafeEqual } from 'node:crypto';
import { failure } from './cash-gateway.js';
import { loadShop, readGateway, writeGateway } from './cloud-store.js';
import { canOperate } from './terminals.js';
import { campaigns, marketingEmail } from './marketing.js';
import { couponEligible, couponUsed, customerInsights } from './promotions.js';
import { marketingCampaignAllowed } from '../src/marketing-preferences.js';
import { brazilDay, isPartnerCode } from '../src/partner-program.js';

const DAY = 86400000;
export const campaignDefaults = { enabled: false, cooldown: 14, rules: {} };

export function marketingOrigin() {
  const base = process.env.CREMOO_PUBLIC_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL &&
    'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL);
  const origin = URL.parse(base ?? '');
  if (origin?.protocol !== 'https:' || origin.username || origin.password) throw failure(503, 'Configure a URL HTTPS da loja em CREMOO_PUBLIC_URL.');
  return origin;
}

export function campaignSettings(input, coupons) {
  const cooldown = input?.cooldown;
  if (typeof input?.enabled !== 'boolean' || !Number.isSafeInteger(cooldown) || cooldown < 3 || cooldown > 90) {
    throw failure(422, 'Informe um intervalo de 3 a 90 dias entre mensagens ao mesmo cliente.');
  }
  const rules = Object.fromEntries(Object.keys(campaigns).map(id => {
    const rule = input.rules?.[id];
    const coupon = rule?.coupon ?? '';
    const copy = typeof rule?.copy === 'string' ? rule.copy.trim() : '';
    const subject = typeof rule?.subject === 'string' ? rule.subject.trim() : '';
    const template = rule?.template || id;
    if (subject.length > 100 || /[\r\n]/.test(subject) || copy.length > 600 || !Object.hasOwn(campaigns, template)
      || (coupon && (!Object.hasOwn(coupons, coupon) || coupons[coupon].customerId
      || coupons[coupon].segment && coupons[coupon].segment !== id))) {
      throw failure(422, 'Confira a mensagem e o público do cupom em ' + campaigns[id].label + '.');
    }
    return [id, { enabled: rule?.enabled === true, coupon, copy, subject, template }];
  }));
  return { enabled: input.enabled, cooldown, rules };
}

function marketingSecret() {
  const secret = process.env.CREMOO_MARKETING_SECRET;
  if (!secret || secret.length < 32) throw failure(503, 'Configure o segredo CREMOO_MARKETING_SECRET na Vercel.');
  return secret;
}

function signature(id) {
  return createHmac('sha256', marketingSecret()).update('cremoo:unsubscribe:' + id).digest('base64url');
}

export function unsubscribeUser(token) {
  const [id, given, extra] = typeof token === 'string' && token.length < 100 ? token.split('.') : [];
  if (!isPartnerCode(id) || !given || extra !== undefined) throw failure(400, 'Link de descadastro inválido.');
  const supplied = Buffer.from(given);
  const expected = Buffer.from(signature(id));
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw failure(400, 'Link de descadastro inválido.');
  return id;
}

export async function validateCampaignActivation(db, config) {
  if (!config.enabled) return;
  const resend = await readGateway(db, 'config', 'resend');
  if (!resend?.key || !resend.sender) throw failure(409, 'Valide a conexão com a Resend antes de ativar as campanhas.');
  if (!process.env.CRON_SECRET) throw failure(503, 'Configure o agendamento da Vercel antes de ativar as campanhas.');
  if (!Object.values(config.rules).some(rule => rule.enabled)) throw failure(422, 'Ative pelo menos uma campanha.');
  marketingSecret();
  marketingOrigin();
}

export function campaignForCustomer(shop, customer, config, insight, origin, { withUnsubscribe = false, now = new Date() } = {}) {
  const selected = insight.campaign || insight.segment;
  const rule = config.rules?.[selected] ?? {};
  const owned = Object.values(shop.coupons ?? {}).find(coupon => coupon.customerId === customer.id
    && couponEligible(coupon, customer.id, insight.segment, now) && !couponUsed(shop.orders, customer.id, coupon.code));
  const suggested = shop.coupons?.[rule.coupon];
  const coupon = owned ?? (couponEligible(suggested, customer.id, insight.segment, now)
    && !couponUsed(shop.orders, customer.id, suggested.code) ? suggested : undefined);
  const unsubscribe = withUnsubscribe
    ? new URL('/api/integrations?' + new URLSearchParams({ provider: 'marketing-unsubscribe', token: customer.id + '.' + signature(customer.id) }), origin)
    : undefined;
  const email = marketingEmail(insight.campaign || rule.template || selected, { name: customer.user_metadata?.name,
    profile: customer.user_metadata?.marketing, favorite: insight.favorite, origin, purchases: insight.profile,
    coupon, copy: rule.copy, subject: rule.subject, unsubscribe });
  return { email, coupon, unsubscribe };
}

export async function runCampaigns(db, now = new Date(), fetcher = fetch) {
  const config = await readGateway(db, 'config', 'marketing-campaigns');
  if (!config?.enabled) return { state: 'disabled' };
  await validateCampaignActivation(db, config);
  const origin = marketingOrigin();
  const day = brazilDay(now);
  if (!await writeGateway(db, 'config', 'marketing-run-' + day, { startedAt: now.toISOString() }, true)) return { state: 'already-run' };
  const [resend, { data: shop }, cursor] = await Promise.all([
    readGateway(db, 'config', 'resend'), loadShop(db), readGateway(db, 'config', 'marketing-cursor')
  ]);
  const page = cursor?.page ?? 1;
  const list = await db.auth.admin.listUsers({ page, perPage: 20 });
  if (list.error) throw failure(503, 'Não foi possível consultar os destinatários.');
  const users = list.data.users;
  const stats = { state: 'checked', accepted: 0, failed: 0, day };
  let index = cursor?.index ?? 0;
  const started = Date.now();
  // Limit a daily run so Resend and the fiscal worker can share the serverless execution window.
  for (; index < users.length && stats.accepted + stats.failed < 5 && Date.now() - started < 15000; index++) {
    const user = users[index];
    if (!user.email || !user.email_confirmed_at || user.is_anonymous || canOperate(user)
      || !marketingCampaignAllowed(user.user_metadata?.marketing)) continue;
    const insight = customerInsights(shop, user.id, shop.orders, now.getTime());
    if (!config.rules?.[insight.segment]?.enabled) continue;
    const logId = 'marketing-contact-' + user.id;
    const last = await readGateway(db, 'config', logId);
    if (last && now.getTime() - Date.parse(last.at) < config.cooldown * DAY) continue;
    const event = 'marketing-message-' + user.id + '-' + insight.segment + '-' + (insight.profile.lastOrderId ?? 'signup');
    if (!await writeGateway(db, 'config', event, { state: 'reserved', at: now.toISOString() }, true)) continue;
    await writeGateway(db, 'config', logId, { at: now.toISOString(), segment: insight.segment, state: 'reserved' });
    const latest = await db.auth.admin.getUserById(user.id);
    if (latest.error || latest.data?.user?.email !== user.email || !latest.data?.user?.email_confirmed_at
      || !marketingCampaignAllowed(latest.data?.user?.user_metadata?.marketing)) {
      await writeGateway(db, 'config', event, { state: 'skipped', at: now.toISOString() });
      continue;
    }
    const { email, unsubscribe } = campaignForCustomer(shop, latest.data.user, config, insight, origin, { withUnsubscribe: true, now });
    const response = await fetcher('https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(2800),
      headers: { authorization: 'Bearer ' + resend.key, 'content-type': 'application/json', 'idempotency-key': event },
      body: JSON.stringify({ from: resend.name + ' <' + resend.sender + '>', to: [user.email], subject: email.subject,
        html: email.html, text: email.text, headers: { 'List-Unsubscribe': '<' + unsubscribe.href + '>',
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } })
    }).catch(() => null);
    const result = await response?.json().catch(() => null);
    const accepted = response?.ok && typeof result?.id === 'string';
    if (accepted) stats.accepted++; else stats.failed++;
    await writeGateway(db, 'config', event, { at: now.toISOString(), state: accepted ? 'accepted' : 'unconfirmed',
      ...(accepted && { messageId: result.id }) });
  }
  await writeGateway(db, 'config', 'marketing-cursor', index >= users.length
    ? { page: list.data.nextPage || 1, index: 0 } : { page, index });
  await writeGateway(db, 'config', 'marketing-last-run', stats);
  return stats;
}
