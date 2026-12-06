import { deliveryDay, deliveryDayBounds } from '../src/delivery-day.js';
import { failure } from './cash-gateway.js';

export function deliveryVisitId(value) {
  return typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value) ? value : undefined;
}

export function deliveryVisitLocation(headers, env = process.env) {
  if (env.VERCEL !== '1') return null;
  const rawCity = headers['x-vercel-ip-city'];
  const country = headers['x-vercel-ip-country'];
  const region = headers['x-vercel-ip-country-region'];
  if (typeof rawCity !== 'string' || rawCity.length > 600 || typeof country !== 'string' || !/^[A-Z]{2}$/.test(country)) return null;
  let city;
  try { city = decodeURIComponent(rawCity).normalize('NFC').trim().replace(/ +/g, ' '); } catch { return null; }
  if (city.length > 100 || !/^\p{L}[\p{L}\p{M}\p{N} .'’()\-]*$/u.test(city)) return null;
  return { geo_city: city, geo_region: typeof region === 'string' && /^[A-Z0-9]{1,3}$/.test(region) ? region : null, geo_country: country };
}
const methods = ['Pix', 'Cartão de crédito'];
const inProgress = new Set(['new', 'starting', 'pending']);
const unfinished = new Set(['failed', 'cancelled', 'expired']);
const trafficPrefix = 'traffic:';
const botAgent = /(?:bot\b|crawler\b|spider\b|headlesschrome|facebookexternalhit|facebot|curl\/|wget\/|python-requests|postmanruntime|go-http-client|undici)/i;

export function detectDeliveryTraffic(userAgent, interaction = false) {
  if (typeof userAgent === 'string' && botAgent.test(userAgent)) return 'bot';
  return interaction && typeof userAgent === 'string' && /\b(?:Mozilla|AppleWebKit)\//i.test(userAgent) ? 'human' : null;
}

export async function markDeliveryTraffic(db, id, type, now = new Date()) {
  const key = `${trafficPrefix}${deliveryDay(now)}:${id}:${type}`;
  // Separate idempotent observations let a detected bot take precedence over a gesture.
  const { error } = await db.from('cremoo_gateway').upsert({ kind: 'config', id: key, data: {} },
    { onConflict: 'kind,id', ignoreDuplicates: true });
  if (error) throw error;
}

export function cleanDeliveryTraffic(db, now = Date.now()) {
  const cutoff = trafficPrefix + deliveryDay(now - 7 * 86_400_000);
  return db.from('cremoo_gateway').delete().eq('kind', 'config').gte('id', trafficPrefix).lt('id', cutoff);
}

async function readRows(query, key) {
  const batch = 1000;
  const rows = [];
  let cursor;
  for (;;) {
    const request = query().order(key).limit(batch);
    const { data, error } = await (cursor ? request.gt(key, cursor) : request);
    if (error) throw failure(503, 'Não foi possível consultar a atividade do delivery.');
    rows.push(...data);
    if (data.length < batch) return rows;
    cursor = data.at(-1)[key];
  }
}

export async function dailyDeliveryActivity(db, now = new Date()) {
  const { day, start, end } = deliveryDayBounds(now);
  const asOf = now.toISOString();
  const prefix = `${trafficPrefix}${day}:`;
  const [visits, attempts, presence, observations] = await Promise.all([
    readRows(() => db.from('cremoo_delivery_visits').select('id,started_at,opened_at,cart_at,checkout_at,method,method_at,city,region,country')
      .gte('started_at', start).lt('started_at', end).lte('started_at', asOf), 'id'),
    readRows(() => db.from('cremoo_delivery_attempts').select('id,visit_id,order_id,method,state,environment,amount,started_at,changed_at,pending_at')
      .gte('changed_at', start).lt('changed_at', end).lte('changed_at', asOf), 'id'),
    readRows(() => db.from('cremoo_delivery_presence').select('connection_id,visit_id,expires_at')
      .eq('visible', true).gt('expires_at', asOf), 'connection_id'),
    readRows(() => db.from('cremoo_gateway').select('id').eq('kind', 'config').like('id', prefix + '%'), 'id')
  ]);
  return deliverySnapshot({ visits, attempts, presence, observations }, now);
}

const trafficCounts = () => ({ human: 0, bot: 0, unknown: 0 });

export function deliverySnapshot({ visits, attempts, presence, observations = [] }, now) {
  const { day, start, end } = deliveryDayBounds(now);
  const cutoff = Date.parse(start);
  const asOf = now.toISOString();
  const today = value => {
    const at = Date.parse(value);
    return at >= cutoff && at <= now.getTime();
  };
  const recentSince = Math.max(cutoff, now.getTime() - 3_600_000);
  const dailyVisits = visits.filter(visit => today(visit.started_at));
  const types = new Map();
  for (const { id } of observations) {
    const [, observedDay, visitId, type] = id.split(':');
    if (observedDay !== day) continue;
    if (type === 'bot' || (type === 'human' && !types.has(visitId))) types.set(visitId, type);
  }
  const visitIds = new Set(dailyVisits.filter(visit => types.get(visit.id) !== 'bot').map(visit => visit.id));
  const active = new Map();
  for (const row of presence) {
    const expires = Date.parse(row.expires_at);
    if (visitIds.has(row.visit_id) && expires > now.getTime() && expires > (active.get(row.visit_id) ?? 0)) active.set(row.visit_id, expires);
  }
  const payments = new Map(methods.map(method => [method, { method, selected: 0, pending: 0, confirmed: 0, failed: 0, amount: 0 }]));
  const converted = new Set();
  const activity = [];
  function record(kind, at, method, order_id = null, amount = null, trafficType) {
    const stamp = Date.parse(at);
    if (stamp >= recentSince && stamp <= now.getTime()) activity.push({ kind, at, method, order_id, amount, trafficType });
  }
  for (const attempt of attempts) {
    const payment = payments.get(attempt.method);
    if (!payment || attempt.environment === 'sandbox') continue;
    const confirmedToday = attempt.state === 'paid' && attempt.environment === 'production' && today(attempt.changed_at);
    if (confirmedToday) {
      payment.confirmed++;
      payment.amount += Number(attempt.amount);
      if (visitIds.has(attempt.visit_id)) converted.add(attempt.visit_id);
    } else if (inProgress.has(attempt.state) && today(attempt.started_at)) payment.pending++;
    else if (unfinished.has(attempt.state) && today(attempt.changed_at)) payment.failed++;
    const visibleState = attempt.state === 'paid' ? confirmedToday : !inProgress.has(attempt.state) || today(attempt.started_at);
    if (visibleState) {
      record(attempt.state, attempt.changed_at, attempt.method, attempt.order_id, attempt.amount);
    }
    if (attempt.state !== 'new') record('new', attempt.started_at, attempt.method, attempt.order_id, attempt.amount);
    if (attempt.state !== 'pending') record('pending', attempt.pending_at, attempt.method, attempt.order_id, attempt.amount);
  }
  const cities = new Map();
  const traffic = trafficCounts();
  let opened = 0, cart = 0, checkout = 0;
  for (const visit of dailyVisits) {
    const type = types.get(visit.id) ?? 'unknown';
    traffic[type]++;
    if (visit.city) {
      const key = JSON.stringify([visit.city, visit.region, visit.country]);
      if (!cities.has(key)) cities.set(key, { city: visit.city, region: visit.region, country: visit.country, sessions: 0, traffic: trafficCounts() });
      cities.get(key).sessions++;
      cities.get(key).traffic[type]++;
    }
    record('visit', visit.started_at, null, null, null, type);
    if (type === 'bot') continue;
    const paid = converted.has(visit.id);
    const reachedCheckout = paid || today(visit.checkout_at);
    const reachedCart = reachedCheckout || today(visit.cart_at);
    if (reachedCheckout) checkout++;
    if (reachedCart) cart++;
    if (reachedCart || today(visit.opened_at)) opened++;
    if (today(visit.method_at) && payments.has(visit.method)) payments.get(visit.method).selected++;
    record('opened', visit.opened_at, null);
    record('cart', visit.cart_at, null);
    record('checkout', visit.checkout_at, null);
    record('method', visit.method_at, visit.method);
  }
  return {
    day, asOf, nextDayAt: end, active: active.size,
    presenceExpiresAt: active.size ? new Date(Math.min(...active.values())).toISOString() : null,
    sessions: visitIds.size, traffic, opened, cart, checkout, converted: converted.size,
    cities: [...cities.values()].sort((a, b) => b.sessions - a.sessions || a.city.localeCompare(b.city, 'pt-BR')).slice(0, 5),
    payments: [...payments.values()],
    activity: activity.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.kind.localeCompare(b.kind)).slice(0, 12)
  };
}
