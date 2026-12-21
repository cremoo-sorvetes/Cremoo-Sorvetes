import { changeShop, cloudDatabase, identity, jsonHandler, loadShop, requireStaff, writeGateway } from '../server/cloud-store.js';
import { failure } from '../server/cash-gateway.js';
import { isOperator, terminalCredentials, terminalPrefix, terminalRecord } from '../server/terminals.js';
import { limitAction } from '../server/request-limits.js';
import { cashDate } from '../src/cash-closing.js';
import { notifyTerminals } from '../server/shop-signals.js';
import { terminalLoginCredentials, terminalLoginName, validTerminalToken } from '../server/terminal-login.js';
import { remoteHost, terminalRdpProfile } from '../server/terminal-remote.js';
import { storeForOperator, terminalScope } from '../server/store-scope.js';
import { bindOperatorTerminal } from '../server/terminal-assignment.js';
import { deliveryCityKey } from '../src/store-coverage.js';
import { pointInProgress } from '../src/point-methods.js';
import { storeDashboard, storeDirectory } from '../server/store-dashboard.js';
import { commitStoreStock, storeStockView } from '../src/store-inventory.js';
import { productStockMode, registerStockEntry } from '../src/inventory-cost.js';
import { applyStockUses } from '../src/recipe-stock.js';

const idPattern = /^pos-terminal-[a-f0-9]{32}$/;
const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const publicDevice = (id, record) => ({
  id, label: record.label, userId: record.userId, status: record.status, seen: record.seen,
  remoteHost: remoteHost(record.remoteHost)
});

async function requestDeviceApproval(db, req, userId, { id, hash }, previous) {
  await limitAction(db, req, 'terminal-enroll', { userId, limit: 5, ipLimit: 20 });
  const label = clean(req.body.label, 65) || 'Computador Windows';
  const pending = { hash, userId, label, status: 'pending', seen: new Date().toISOString() };
  const table = db.from('cremoo_gateway');
  if (previous) {
    const { data, error } = await table.update({ data: pending }).eq('kind', 'config').eq('id', id)
      .eq('data', JSON.stringify(previous)).select('id').maybeSingle();
    if (error) throw failure(503, 'Não foi possível solicitar autorização.');
    if (!data) throw failure(409, 'O cadastro deste computador mudou. Tente entrar novamente.');
  } else {
    const { error } = await table.insert({ kind: 'config', id, data: pending });
    if (error?.code === '23505') throw failure(409, 'O computador acabou de ser cadastrado. Tente entrar novamente.');
    if (error) throw failure(503, 'Não foi possível registrar o computador.');
  }
  await notifyTerminals(db);
}

async function presence(db, user, req) {
  if (!isOperator(user) || user.app_metadata.pos_enabled !== true) throw failure(403, 'Use uma conta de operador ativa.');
  if (user.app_metadata.pos_token !== true) throw failure(403, 'Peça ao administrador para definir seu token de 9 dígitos em Lojas.');
  const { id, hash } = terminalCredentials(req);
  const previous = await terminalRecord(db, id);
  if (!previous) {
    await requestDeviceApproval(db, req, user.id, { id, hash });
    return { status: 'pending' };
  }
  if (previous.status === 'removed') throw failure(403, 'Este computador foi removido do PDV. Saia da sessão e solicite uma nova autorização na tela de acesso.');
  if (previous.hash !== hash) throw failure(403, 'Não foi possível identificar este computador.');
  if (previous.status !== 'blocked' && previous.userId !== user.id) await bindOperatorTerminal(db, user, { id });
  if (previous.status !== 'blocked' && (previous.userId !== user.id || Date.now() - Date.parse(previous.seen) > 8000)) {
    // Match the record read to avoid overwriting a concurrent approval, block or support request.
    const { error } = await db.from('cremoo_gateway').update({ data: { ...previous, userId: user.id, seen: new Date().toISOString() } })
      .eq('kind', 'config').eq('id', id).eq('data', JSON.stringify(previous));
    if (error) throw failure(503, 'Não foi possível atualizar o computador.');
    if (previous.userId !== user.id || Date.now() - Date.parse(previous.seen) >= 30000) await notifyTerminals(db);
  }
  return { status: previous.status };
}

async function listOperators(db) {
  const operators = [];
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw failure(503, 'Não foi possível consultar os operadores.');
    operators.push(...data.users.filter(isOperator));
    if (!data.nextPage || data.users.length < 100) break;
  }
  return operators;
}

async function listDevices(db) {
  const devices = [];
  const size = 250;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await db.from('cremoo_gateway').select('id,data').eq('kind', 'config').like('id', terminalPrefix + '%')
      .in('data->>status', ['active', 'pending', 'blocked']).order('id').range(offset, offset + size - 1);
    if (error) throw failure(503, 'Não foi possível consultar os computadores.');
    devices.push(...data.map(row => publicDevice(row.id, row.data)));
    if (data.length < size) return devices;
  }
}

async function list(db, query) {
  const today = cashDate(Date.now());
  if (query.view === 'stores' || query.storeId) {
    const { data } = await loadShop(db);
    if (!query.storeId) return { stores: storeDirectory(data, today) };
    if (typeof query.storeId !== 'string' || !Object.hasOwn(data.stores, query.storeId)) throw failure(404, 'Loja indisponível.');
    return { store: storeDashboard(data, data.stores[query.storeId], today) };
  }
  const [users, devices, { data }] = await Promise.all([listOperators(db), listDevices(db), loadShop(db)]);
  const deviceStores = new Map(Object.values(data.stores).flatMap(store => store.terminals.map(id => [id, store.id])));
  devices.sort((a, b) => Date.parse(b.seen) - Date.parse(a.seen));
  const lastStore = new Map(devices.filter(device => deviceStores.has(device.id)).reverse()
    .map(device => [device.userId, deviceStores.get(device.id)]));
  const operators = users.map(user => ({
    id: user.id, name: user.user_metadata?.name, hasToken: user.app_metadata.pos_token === true,
    enabled: user.app_metadata.pos_enabled === true,
    storeId: storeForOperator(data, user)?.id ?? (!user.app_metadata.pos_store_id ? lastStore.get(user.id) : undefined)
  }));
  return { operators, devices };
}

async function changeStoreInventory(db, body) {
  const { storeId, kind, id, operation, qty } = body;
  if (!['ingredients', 'products'].includes(kind) || typeof id !== 'string' || typeof storeId !== 'string'
    || !['receive', 'transfer', 'withdraw', 'minimum'].includes(operation) || !Number.isSafeInteger(qty) || qty < 0
    || (operation !== 'minimum' && qty === 0)) throw failure(400, 'Confira os dados do estoque.');
  await changeShop(db, current => {
    if (!Object.hasOwn(current.stores, storeId)) throw failure(404, 'Loja indisponível.');
    const local = storeStockView(current, storeId);
    const item = local[kind].find(entry => entry.id === id);
    if (!item || (kind === 'products' && (item.archivedAt || productStockMode(item) !== 'unit'))) {
      throw failure(404, 'Item indisponível no estoque.');
    }
    if (operation === 'transfer') {
      const source = current[kind].find(entry => entry.id === id);
      if (qty > source.stock || !Number.isSafeInteger(item.stock + qty)) throw failure(409, 'Confira o saldo disponível no estoque geral.');
      const uses = [{ uses: [{ kind, id, qty, unitCost: source.unitCost }], qty: 1 }];
      const now = new Date().toISOString();
      const base = { ...current, ...applyStockUses(current, uses, -1, `Transferência para ${current.stores[storeId].name}`, now) };
      const branch = storeStockView(base, storeId);
      const received = applyStockUses(branch, uses, 1, 'Transferência do estoque geral', now);
      return { data: { ...base, ...commitStoreStock(base, branch, received, storeId) } };
    }
    let next;
    if (operation === 'receive') {
      const result = registerStockEntry(local, { [kind === 'ingredients' ? 'ingredientId' : 'productId']: id,
        qty, format: body.format, totalCost: body.totalCost, note: clean(body.note, 180) });
      if (result.error) throw failure(400, result.error);
      next = result.data;
    } else if (operation === 'withdraw') {
      const note = clean(body.note, 180);
      if (!note || qty > item.stock) throw failure(409, 'Informe o motivo e uma quantidade dentro do saldo da loja.');
      next = applyStockUses(local, [{ uses: [{ kind, id, qty }], qty: 1 }],
        -1, `Baixa manual · ${note}`, new Date().toISOString());
    } else next = { ...local, [kind]: local[kind].map(entry => entry === item ? { ...item, minimum: qty } : entry) };
    return { data: { ...current, ...commitStoreStock(current, local, next, storeId) } };
  });
  return { ok: true };
}

async function saveStore(db, body) {
  const id = body.id || crypto.randomUUID();
  const name = clean(body.name, 80);
  const pointId = clean(body.pointId, 100);
  const terminals = body.terminals;
  if (!/^[a-f0-9-]{36}$/.test(id) || !name || !Array.isArray(body.cities) || !body.cities.length || body.cities.length > 40
    || !Array.isArray(terminals) || terminals.length > 100 || new Set(terminals).size !== terminals.length
    || terminals.some(terminal => !idPattern.test(terminal)) || (pointId && !/^[A-Za-z0-9_-]{8,100}$/.test(pointId))) {
    throw failure(400, 'Informe a loja, as cidades com UF e os computadores corretamente.');
  }
  const cities = body.cities.map(city => ({ city: clean(city?.city, 70), state: clean(city?.state, 2).toUpperCase() }));
  const keys = cities.map(deliveryCityKey);
  if (keys.some((key, index) => !key || !/^[\p{L}\p{M}0-9'’ .-]+$/u.test(cities[index].city))
    || new Set(keys).size !== keys.length) throw failure(400, 'Confira as cidades, as UFs e os endereços repetidos.');
  await changeShop(db, async current => {
    if (terminals.length) {
      const { data, error } = await db.from('cremoo_gateway').select('id').eq('kind', 'config').in('id', terminals)
        .in('data->>status', ['active', 'pending', 'blocked']);
      if (error || data.length !== terminals.length) throw failure(409, 'Confira os computadores cadastrados.');
    }
    const previous = current.stores[id];
    if (body.id && !previous) throw failure(404, 'Loja indisponível.');
    const other = Object.values(current.stores).filter(store => store.id !== id);
    if (other.some(store => store.cities.some(city => keys.includes(deliveryCityKey(city))))) {
      throw failure(409, 'Uma das cidades já é atendida por outra loja.');
    }
    if (pointId && other.some(store => store.pointId === pointId)) throw failure(409, 'Esta Point já pertence a outra loja.');
    if (other.some(store => store.terminals.some(terminal => terminals.includes(terminal)))) {
      throw failure(409, 'Remova primeiro o computador da loja em que está vinculado.');
    }
    const added = terminals.filter(terminal => !previous?.terminals.includes(terminal));
    const removed = (previous?.terminals ?? []).filter(terminal => !terminals.includes(terminal));
    const busyTerminal = added.some(terminal => {
      const scope = terminalScope(current, terminal);
      return scope.shift || scope.orders.some(pointInProgress);
    });
    if ((removed.length && current.storeShifts[id]) || busyTerminal) {
      throw failure(409, 'Feche o caixa ativo antes de mover um computador.');
    }
    return { data: { ...current, stores: { ...current.stores,
      [id]: { id, name, cities, terminals, pointId, deliveryOpen: previous?.deliveryOpen !== false } } } };
  });
  return { ok: true };
}

async function removeDevice(db, id, previous) {
  if (previous.status !== 'removed') {
    const { data: shop } = await loadShop(db);
    const { store, shift, orders } = terminalScope(shop, id);
    if (store) throw failure(409, 'Desvincule o computador da loja antes de apagar.');
    if (shift || orders.some(pointInProgress)) throw failure(409, 'Encerre o caixa e os pagamentos pendentes antes de apagar.');

    // Retain the device ID so a running installation cannot enroll itself again.
    const { data, error } = await db.from('cremoo_gateway').update({ data: { status: 'removed', hash: previous.hash } })
      .eq('kind', 'config').eq('id', id).eq('data', JSON.stringify(previous)).select('id').maybeSingle();
    if (error || !data) throw failure(409, 'O registro mudou. Tente apagar novamente.');
  }
  // Invalidate concurrent store saves that validated the device before removal.
  await changeShop(db, current => ({ data: { ...current, stores: Object.fromEntries(Object.entries(current.stores)
    .map(([key, store]) => [key, store.terminals.includes(id)
      ? { ...store, terminals: store.terminals.filter(terminal => terminal !== id) } : store])) } }));
  await notifyTerminals(db);
  return { ok: true };
}

async function login(db, req, body) {
  const { id, hash } = terminalCredentials(req);
  const terminal = await terminalRecord(db, id);
  if (terminal?.status === 'blocked') {
    throw failure(403, 'Este computador está bloqueado. O administrador pode revisar o acesso em Lojas.');
  }
  const removed = terminal?.status === 'removed';
  if (terminal && (!removed || terminal.hash) && terminal.hash !== hash) {
    throw failure(403, 'Não foi possível identificar este computador. Fale com o administrador.');
  }
  if (removed && body.requestApproval !== true) return { status: 'approval-required' };
  await limitAction(db, req, 'terminal-login-device', { userId: id, limit: 8, ipLimit: 30, windowMs: 15 * 60_000 });
  const { loginId, email, password } = await terminalLoginCredentials(db, body.name, body.token);
  await limitAction(db, req, 'terminal-login-name', { userId: loginId, limit: 9, windowMs: 15 * 60_000 });
  const options = typeof body.captchaToken === 'string' && body.captchaToken.length < 4096 ? { captchaToken: body.captchaToken } : undefined;
  const { data, error } = await cloudDatabase().auth.signInWithPassword({ email, password, options });
  if (error?.status === 429) throw failure(429, 'Muitas tentativas. Aguarde e tente novamente.');
  if (error && (!error.status || error.status >= 500)) throw failure(503, 'O login do PDV está temporariamente indisponível.');
  if (!data?.session || !isOperator(data.user) || data.user.app_metadata.pos_enabled !== true || data.user.app_metadata.pos_token !== true) {
    throw failure(401, 'Confira o nome, o token e se o acesso está ativo.');
  }
  if (!terminal || removed) await requestDeviceApproval(db, req, data.user.id, { id, hash }, terminal);
  await bindOperatorTerminal(db, data.user, { id });
  const { access_token, refresh_token } = data.session;
  return { access_token, refresh_token };
}

export default jsonHandler(async req => {
  const db = cloudDatabase();
  const body = req.body ?? {};
  if (req.method === 'POST' && body.action === 'login') return login(db, req, body);
  if (req.method === 'POST' && body.action === 'presence') return presence(db, await identity(db, req, true, true), req);
  const admin = await identity(db, req);
  requireStaff(admin);
  if (req.method === 'GET') return list(db, req.query ?? {});
  if (req.method !== 'POST') throw failure(405, 'Método não permitido.');
  await limitAction(db, req, 'terminal-admin', { userId: admin.id, limit: 40 });
  if (body.action === 'store-save') return saveStore(db, body);
  if (body.action === 'store-stock') return changeStoreInventory(db, body);
  if (body.action === 'create') {
    const { data } = await loadShop(db);
    if (typeof body.storeId !== 'string' || !Object.hasOwn(data.stores, body.storeId)) throw failure(400, 'Selecione a loja do operador.');
    const { name, email, password } = await terminalLoginCredentials(db, body.name, body.token);
    const { error } = await db.auth.admin.createUser({ email, password, email_confirm: true,
      user_metadata: { name }, app_metadata: { cremoo_role: 'pos_operator', pos_enabled: true, pos_token: true, pos_store_id: body.storeId } });
    if (error?.code === 'email_exists' || error?.code === 'user_already_exists') throw failure(409, 'Já existe um operador com esse nome.');
    if (error) throw failure(503, 'Não foi possível criar o login do PDV.');
    await notifyTerminals(db);
    return { ok: true };
  }
  if (['operator', 'password', 'operator-store', 'operator-delete'].includes(body.action)) {
    if (!/^[a-f0-9-]{36}$/.test(body.id)) throw failure(400, 'Operador inválido.');
    const { data, error: userError } = await db.auth.admin.getUserById(body.id);
    if (userError && userError.status !== 404) throw failure(503, 'Não foi possível consultar o operador.');
    if (!isOperator(data?.user)) throw failure(404, 'Operador indisponível.');
    if (body.action === 'operator-delete') {
      const { error } = await db.auth.admin.deleteUser(body.id);
      if (error && error.status !== 404) throw failure(503, 'Não foi possível apagar o login.');
      await notifyTerminals(db);
      return { ok: true };
    }
    const enabled = body.action === 'operator';
    if (enabled && typeof body.enabled !== 'boolean') throw failure(400, 'Operador inválido.');
    let update;
    if (body.action === 'operator-store') {
      const { data: current } = await loadShop(db);
      if (typeof body.storeId !== 'string' || !Object.hasOwn(current.stores, body.storeId)) throw failure(400, 'Selecione a loja do operador.');
      update = { app_metadata: { ...data.user.app_metadata, pos_store_id: body.storeId } };
    } else if (enabled) update = { app_metadata: { ...data.user.app_metadata, pos_enabled: body.enabled } };
    else {
      const name = terminalLoginName(body.name);
      if (!name || !validTerminalToken(body.token)) throw failure(400, 'Informe o nome e um token de 9 dígitos.');
      const { email, password } = await terminalLoginCredentials(db, name, body.token);
      update = { email, password, email_confirm: true, user_metadata: { ...data.user.user_metadata, name },
        app_metadata: { ...data.user.app_metadata, pos_token: true } };
    }
    const { error } = await db.auth.admin.updateUserById(body.id, update);
    if (error?.code === 'email_exists') throw failure(409, 'Já existe um operador com esse nome.');
    if (error) throw failure(503, 'Não foi possível atualizar o acesso.');
    await notifyTerminals(db);
    return { ok: true };
  }
  if (!idPattern.test(body.id)) throw failure(400, 'Computador inválido.');
  const previous = await terminalRecord(db, body.id);
  if (!previous) throw failure(404, 'Computador indisponível.');
  if (body.action === 'device-delete') return removeDevice(db, body.id, previous);
  if (previous.status === 'removed') throw failure(404, 'Computador indisponível.');
  let next;
  if (body.action === 'device' && ['active', 'blocked'].includes(body.status)) next = { ...previous, status: body.status, support: null };
  if (body.action === 'remote-profile') {
    const profile = terminalRdpProfile(previous.remoteHost);
    if (previous.status !== 'active' || !profile) throw failure(409, 'Autorize o computador e configure o endereço remoto.');
    await writeGateway(db, 'config', 'pos-rdp-audit-' + crypto.randomUUID(), {
      terminalId: body.id, adminId: admin.id, host: previous.remoteHost, issuedAt: new Date().toISOString()
    }, true);
    return { profile };
  }
  if (body.action === 'remote-config' && previous.status === 'active') {
    const host = body.host === '' ? null : remoteHost(body.host);
    if (!host && body.host !== '') throw failure(400, 'Use um IP privado ou um nome do domínio corporativo configurado.');
    next = { ...previous, remoteHost: host, support: null };
  }
  if (!next) throw failure(400, 'Ação indisponível para este computador.');
  const { data, error } = await db.from('cremoo_gateway').update({ data: next }).eq('kind', 'config').eq('id', body.id)
    .eq('data', JSON.stringify(previous)).select('id').maybeSingle();
  if (error || !data) throw failure(409, 'O registro mudou. Atualize e tente novamente.');
  await notifyTerminals(db);
  return { ok: true };
});
