import { cloudDatabase, identity, jsonHandler, loadShop, requireStaff } from '../server/cloud-store.js';
import { failure } from '../server/cash-gateway.js';
import { isOperator, terminalCredentials, terminalPrefix, terminalRecord } from '../server/terminals.js';
import { limitAction } from '../server/request-limits.js';
import { cashDate } from '../src/cash-closing.js';
import { notifyTerminals } from '../server/shop-signals.js';

const idPattern = /^pos-terminal-[a-f0-9]{32}$/;
const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const validPassword = password => typeof password === 'string' && password.length >= 10 && password.length <= 72;
const publicDevice = (id, record) => ({
  id, label: record.label, userId: record.userId, status: record.status, seen: record.seen,
  support: record.support?.expires > Date.now() ? { expires: record.support.expires } : null
});

async function presence(db, user, req) {
  if (!isOperator(user) || user.app_metadata.pos_enabled !== true) throw failure(403, 'Use uma conta de operador ativa.');
  const { id, hash } = terminalCredentials(req);
  const previous = await terminalRecord(db, id);
  const table = db.from('cremoo_gateway');
  if (!previous) {
    await limitAction(db, req, 'terminal-enroll', { userId: user.id, limit: 5, ipLimit: 20 });
    const label = clean(req.body.label, 65) || 'Computador Windows';
    const { error } = await table.insert({ kind: 'config', id, data: { hash, userId: user.id, label, status: 'pending', seen: new Date().toISOString() } });
    if (error && error.code !== '23505') throw failure(503, 'Não foi possível registrar o computador.');
    if (!error) await notifyTerminals(db);
    return { status: 'pending' };
  }
  if (previous.hash !== hash) throw failure(403, 'Não foi possível identificar este computador.');
  if (previous.status !== 'blocked' && (previous.userId !== user.id || Date.now() - Date.parse(previous.seen) > 8000)) {
    // Match the record read to avoid overwriting a concurrent approval, block or support request.
    const { error } = await table.update({ data: { ...previous, userId: user.id, seen: new Date().toISOString() } })
      .eq('kind', 'config').eq('id', id).eq('data', JSON.stringify(previous));
    if (error) throw failure(503, 'Não foi possível atualizar o computador.');
  }
  return { status: previous.status, support: previous.status === 'active' && previous.support?.expires > Date.now() ? previous.support : null };
}

async function list(db) {
  const operators = [];
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw failure(503, 'Não foi possível consultar os operadores.');
    operators.push(...data.users.filter(isOperator).map(user => ({
      id: user.id, name: user.user_metadata?.name, email: user.email, enabled: user.app_metadata.pos_enabled === true
    })));
    if (!data.nextPage || data.users.length < 100) break;
  }
  const [{ data, error }, shop] = await Promise.all([
    db.from('cremoo_gateway').select('id,data').eq('kind', 'config').like('id', terminalPrefix + '%').limit(500),
    loadShop(db)
  ]);
  if (error) throw failure(503, 'Não foi possível consultar os computadores.');
  const { orders, shift, shifts, settings } = shop.data;
  const today = cashDate(Date.now());
  const sales = orders.filter(order => order.channel === 'PDV' && order.status === 'Concluído' && cashDate(order.created) === today);
  const closing = shifts.filter(item => (item.businessDay ?? cashDate(item.closed)) === today);
  const terminalSales = new Map();
  for (const order of sales) {
    if (!order.terminalId) continue;
    const totals = terminalSales.get(order.terminalId) ?? { count: 0, amount: 0 };
    totals.count++;
    totals.amount += order.total;
    terminalSales.set(order.terminalId, totals);
  }
  return { operators, devices: data.map(row => ({
    ...publicDevice(row.id, row.data), sales: terminalSales.get(row.id) ?? { count: 0, amount: 0 }
  })), unit: settings.unit, shift, closing,
    salesCount: sales.length, salesTotal: sales.reduce((total, order) => total + order.total, 0) };
}

export default jsonHandler(async req => {
  const db = cloudDatabase();
  const body = req.body ?? {};
  if (req.method === 'POST' && body.action === 'presence') return presence(db, await identity(db, req, true, true), req);
  const admin = await identity(db, req);
  requireStaff(admin);
  if (req.method === 'GET') return list(db);
  if (req.method !== 'POST') throw failure(405, 'Método não permitido.');
  await limitAction(db, req, 'terminal-admin', { userId: admin.id, limit: 40 });
  if (body.action === 'create') {
    const email = clean(body.email, 254).toLowerCase();
    const name = clean(body.name, 100);
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !validPassword(body.password)) {
      throw failure(400, 'Informe nome, e-mail e uma senha de 10 a 72 caracteres.');
    }
    const { error } = await db.auth.admin.createUser({ email, password: body.password, email_confirm: true,
      user_metadata: { name }, app_metadata: { cremoo_role: 'pos_operator', pos_enabled: true } });
    if (error) throw failure(error.status < 500 ? 409 : 503, 'Confira se o e-mail já está cadastrado e se a senha atende aos requisitos.');
    await notifyTerminals(db);
    return { ok: true };
  }
  if (['operator', 'password'].includes(body.action)) {
    if (!/^[a-f0-9-]{36}$/.test(body.id)) throw failure(400, 'Operador inválido.');
    const { data } = await db.auth.admin.getUserById(body.id);
    if (!isOperator(data?.user)) throw failure(404, 'Operador indisponível.');
    const enabled = body.action === 'operator';
    if (enabled && typeof body.enabled !== 'boolean') throw failure(400, 'Operador inválido.');
    if (!enabled && !validPassword(body.password)) throw failure(400, 'A senha precisa ter de 10 a 72 caracteres.');
    const update = enabled ? { app_metadata: { ...data.user.app_metadata, pos_enabled: body.enabled } } : { password: body.password };
    const { error } = await db.auth.admin.updateUserById(body.id, update);
    if (error) throw failure(503, 'Não foi possível atualizar o acesso.');
    await notifyTerminals(db);
    return { ok: true };
  }
  if (!idPattern.test(body.id)) throw failure(400, 'Computador inválido.');
  const previous = await terminalRecord(db, body.id);
  if (!previous) throw failure(404, 'Computador indisponível.');
  let next;
  if (body.action === 'device' && ['active', 'blocked'].includes(body.status)) next = { ...previous, status: body.status, support: null };
  if (body.action === 'support' && previous.status === 'active' && /^[a-z0-9]{6}$/i.test(body.code ?? '')) {
    next = { ...previous, support: { code: body.code.toUpperCase(), expires: Date.now() + 8 * 60_000 } };
  }
  if (!next) throw failure(400, 'Confira a ação e o código da Assistência Rápida.');
  const { data, error } = await db.from('cremoo_gateway').update({ data: next }).eq('kind', 'config').eq('id', body.id)
    .eq('data', JSON.stringify(previous)).select('id').maybeSingle();
  if (error || !data) throw failure(409, 'O registro mudou. Atualize e tente novamente.');
  await notifyTerminals(db);
  return { ok: true };
});
