import { createECDH, createHmac, createPrivateKey, createPublicKey, randomUUID, sign } from 'node:crypto';
import { appearanceMode } from '../src/appearance.js';

export const catalogTopic = 'cremoo-catalog-v1';
const secret = () => process.env.SUPABASE_SERVICE_ROLE_KEY;
const privateTopic = name => 'cremoo-shop-' + createHmac('sha256', secret()).update(name).digest('hex');
const staffTopic = () => privateTopic('staff');
const operatorTopic = () => privateTopic('operators');
const customerTopic = id => privateTopic('customer:' + id);
let signingKeys;

function keys() {
  if (signingKeys) return signingKeys;
  const curve = createECDH('prime256v1');
  const order = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
  const seed = createHmac('sha256', secret()).update('cremoo-catalog-signing-v1').digest('hex');
  const scalar = (BigInt('0x' + seed) % (order - 1n) + 1n).toString(16).padStart(64, '0');
  const d = Buffer.from(scalar, 'hex');
  curve.setPrivateKey(d);
  const point = curve.getPublicKey();
  const key = createPrivateKey({ format: 'jwk', key: {
    kty: 'EC', crv: 'P-256', d: d.toString('base64url'),
    x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url')
  } });
  return signingKeys = { key, publicKey: createPublicKey(key).export({ format: 'jwk' }) };
}

export function shopRealtime(user, staff) {
  return staff ? { staff: user.app_metadata?.cremoo_role === 'pos_operator' ? operatorTopic() : staffTopic() } : {
    catalog: catalogTopic, catalogKey: keys().publicKey, ...(user && { customer: customerTopic(user.id) })
  };
}

export async function publishShopSignals(db, signals) {
  await Promise.allSettled(signals.map(async ({ topic, scopes }) => {
    const channel = db.channel(topic);
    try {
      const payload = topic === catalogTopic ? publicSignal(scopes?.[0]) : { scopes };
      await channel.httpSend('changed', payload, { timeout: 1500 });
    } finally { await db.removeChannel(channel); }
  }));
}

function publicSignal(scope = 'shop') {
  const stamp = Date.now();
  const nonce = randomUUID();
  const signature = sign('sha256', Buffer.from(`${catalogTopic}:${stamp}:${nonce}:${scope}`), {
    key: keys().key, dsaEncoding: 'ieee-p1363'
  }).toString('base64');
  return { stamp, nonce, scope, signature };
}

const staff = (...scopes) => ({ topic: staffTopic(), scopes });
const catalog = (scope = 'shop') => ({ topic: catalogTopic, scopes: [scope] });
const customer = (id, ...scopes) => ({ topic: customerTopic(id), scopes });
const snapshotChanged = (before, after) => JSON.stringify(before) !== JSON.stringify(after);

export function notifyTerminals(db) {
  return publishShopSignals(db, [staff('terminals'), { topic: operatorTopic(), scopes: ['shop'] }]);
}

export function shopWriteSignals(before, after) {
  const scopes = ['shop'];
  const signals = [];
  if (appearanceMode(before.settings.appearanceMode) !== appearanceMode(after.settings.appearanceMode)) {
    signals.push(catalog('appearance'));
  }
  const publicFields = ['products', 'addons', 'ingredients', 'hiddenPosCollections', 'storeInventory'];
  const couponsChanged = before.coupons !== after.coupons && snapshotChanged(before.coupons, after.coupons);
  const storesChanged = before.stores !== after.stores && snapshotChanged(before.stores, after.stores);
  if (storesChanged) scopes.push('terminals');
  if (couponsChanged || publicFields.some(key => before[key] !== after[key] && snapshotChanged(before[key], after[key]))
    || storesChanged
    || ['name', 'unit', 'fee', 'deliveryOpen'].some(key => before.settings[key] !== after.settings[key])) signals.push(catalog(couponsChanged ? 'pricing' : 'shop'));
  const affected = new Set();
  if (before.orders !== after.orders && snapshotChanged(before.orders, after.orders)) {
    scopes.push('directory');
    const previous = new Map(before.orders.map(order => [order.id, order]));
    for (const order of after.orders) {
      const old = previous.get(order.id);
      previous.delete(order.id);
      if (order.channel === 'Delivery' && snapshotChanged(old, order)) {
        if (order.customerId) affected.add(order.customerId);
        if (old?.customerId) affected.add(old.customerId);
        if (order.courier?.userId) affected.add(order.courier.userId);
        if (old?.courier?.userId) affected.add(old.courier.userId);
      }
    }
    for (const order of previous.values()) if (order.channel === 'Delivery' && order.customerId) affected.add(order.customerId);
  }
  if (before.partners !== after.partners || before.courierPayouts !== after.courierPayouts) {
    const accounts = new Set([...Object.keys(before.partners ?? {}), ...Object.keys(after.partners ?? {})]);
    for (const id of accounts) {
      if (snapshotChanged(before.partners?.[id], after.partners?.[id])
        || snapshotChanged(before.courierPayouts, after.courierPayouts)) affected.add(id);
    }
  }
  return [staff(...scopes), { topic: operatorTopic(), scopes }, ...signals, ...[...affected].map(id => customer(id, 'shop'))];
}

export function notifyShopConfig(db, id) {
  if (['focus-nfce', 'native-nfce', 'fiscal-provider'].includes(id)) {
    return publishShopSignals(db, [catalog(), staff('shop', 'fiscal-settings')]);
  }
  if (id.startsWith('mercado-pago-')) return publishShopSignals(db, [staff('gateways')]);
  if (id.startsWith('marketing-') || id === 'resend') return publishShopSignals(db, [staff('marketing')]);
  if (id.startsWith('device-')) return publishShopSignals(db, [staff('directory')]);
}

export function notifyProfile(db, id) {
  return publishShopSignals(db, [staff('directory'), { topic: operatorTopic(), scopes: ['directory'] }, customer(id, 'shop')]);
}

export function notifyFiscalDocument(db, order) {
  return publishShopSignals(db, [staff('fiscal-documents'), { topic: operatorTopic(), scopes: ['fiscal-documents'] },
    ...(order?.channel === 'Delivery' && order.customerId ? [customer(order.customerId, 'fiscal-documents')] : [])]);
}
