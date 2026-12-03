import { cloudDatabase, identity, isStaff, jsonHandler, loadShop, requireStaff, writeGateway } from '../server/cloud-store.js';
import { fiscalColumns, fiscalConfig, fiscalTable, processFiscalOrder, validateFiscalSettings, verifyFiscalToken } from '../server/fiscal.js';
import { failure } from '../server/cash-gateway.js';

const publicSettings = config => {
  if (!config) return null;
  const { key, ...settings } = config;
  return { ...settings, hasKey: Boolean(key) };
};

export default jsonHandler(async req => {
  const db = cloudDatabase();
  const user = await identity(db, req);
  const orderId = req.query?.order;
  if (req.method === 'GET' && orderId) {
    if (typeof orderId !== 'string' || !/^\d{1,16}$/.test(orderId)) throw failure(400, 'Pedido inválido.');
    if (!isStaff(user)) {
      const { data } = await loadShop(db);
      if (!data.orders.some(order => String(order.id) === orderId && order.customerId === user.id && order.onlinePayment?.state === 'paid')) {
        throw failure(404, 'Pedido indisponível.');
      }
    }
    const { data, error } = await fiscalTable(db).select(fiscalColumns).eq('order_id', orderId).maybeSingle();
    if (error) throw failure(503, 'A fila fiscal está indisponível.');
    if (!isStaff(user) && (data?.status !== 'authorized' || data.environment !== 'production')) return { invoice: null };
    return { invoice: data };
  }
  requireStaff(user);
  if (req.method === 'GET') {
    const config = await fiscalConfig(db);
    const queue = fiscalTable(db).select(fiscalColumns).order('confirmed_at', { ascending: false }).limit(30);
    if (config?.startedAt) {
      const channels = [config.pdv && 'PDV', config.delivery && 'Delivery'].filter(Boolean);
      if (channels.length) queue.or('environment.not.is.null,and(confirmed_at.gte.' + config.startedAt + ',channel.in.(' + channels.join(',') + '))');
      else queue.not('environment', 'is', null);
    } else queue.not('environment', 'is', null);
    const { data: rows, error } = await queue;
    return { settings: publicSettings(config), rows: rows ?? [], storageReady: !error };
  }
  if (req.method !== 'POST') throw failure(405, 'Método não permitido.');
  const body = req.body ?? {};
  if (body.action === 'retry') {
    if (typeof body.orderId !== 'string' || !/^\d{1,16}$/.test(body.orderId)) throw failure(400, 'Pedido inválido.');
    return { invoice: (await processFiscalOrder(db, body.orderId, { retry: true })) ?? null };
  }
  if (body.action !== 'settings') throw failure(400, 'Operação fiscal inválida.');
  const [{ data }, previous] = await Promise.all([loadShop(db), fiscalConfig(db)]);
  const next = validateFiscalSettings(body, previous, data.products);
  if (next.key && (next.key !== previous?.key || !previous?.enabled && next.enabled)) await verifyFiscalToken(next);
  if (next.enabled) {
    const { error, count } = await fiscalTable(db).select('order_id', { head: true, count: 'exact' })
      .eq('environment', 'homologation').eq('issuer', next.cnpj).eq('status', 'authorized');
    if (error) throw failure(503, 'Aplique a migração fiscal no Supabase antes de ativar.');
    if (next.mode === 'production' && !count) throw failure(409, 'Autorize primeiro uma NFC-e em homologação para este CNPJ.');
  }
  const sameConfiguration = next.mode === previous?.mode && next.cnpj === previous.cnpj;
  next.startedAt = sameConfiguration && previous.startedAt || (next.enabled ? new Date().toISOString() : null);
  await writeGateway(db, 'config', 'focus-nfce', next);
  return { settings: publicSettings(next) };
});
