import { awaitingDeliveryPayment, deliveryCartLines, registerOrder, subtotal } from '../src/store.js';
import { paidAddonProducts } from '../src/paid-addons.js';
import { deliveryAddressText, normalizeDeliveryAddress } from '../src/delivery-address.js';
import { failure } from '../server/cash-gateway.js';
import { addonFiscalReady, fiscalConfig, scheduleFiscalOrder } from '../server/fiscal.js';
import { fiscalCpf } from '../src/fiscal-fields.js';
import { changeShop, cloudDatabase, customerCodes, customerProfile, customerShop, identity, isStaff, jsonHandler, loadAppearance, loadShop, requireStaff, saveShop, updateAdminState, writeGateway } from '../server/cloud-store.js';
import { couponCode, customerInsights, quoteCoupon } from '../server/promotions.js';
import { limitAction } from '../server/request-limits.js';
import { deliveryVisitId } from '../server/delivery-activity.js';
import { mercadoConfig } from '../server/mercado-pago.js';
import { notifyProfile, shopRealtime } from '../server/shop-signals.js';
import { marketingPreferences } from '../src/marketing-preferences.js';
import { canOperate, isOperator, requireOperator } from '../server/terminals.js';
import { terminalOperation, terminalSale } from '../server/terminal-sales.js';
import { operatorTerminalScope, resolveDeliveryStore, storeForAddress, storeForOperator, storeForTerminal } from '../server/store-scope.js';
import { bindOperatorTerminal } from '../server/terminal-assignment.js';
import { appearanceMode, appearanceModes } from '../src/appearance.js';
import { storeStockView } from '../src/store-inventory.js';

async function customers(db, shop) {
  const profiles = [];
  const orders = new Map();
  for (const order of shop.orders) {
    if (!order.customerId) continue;
    if (!orders.has(order.customerId)) orders.set(order.customerId, []);
    orders.get(order.customerId).push(order);
  }
  for (let page = 1; ; page++) {
    const result = await db.auth.admin.listUsers({ page, perPage: 100 });
    if (result.error) throw failure(503, 'Não foi possível consultar os clientes.');
    const users = result.data.users.filter(user => !user.is_anonymous && !canOperate(user));
    if (users.length) {
      const [codes, devices] = await Promise.all([
        customerCodes(db, users.map(user => user.id)),
        db.from('cremoo_gateway').select('id,data').eq('kind', 'config').in('id', users.map(user => 'device-' + user.id))
      ]);
      const byId = new Map((devices.data ?? []).map(row => [row.id, row.data.label]));
      profiles.push(...users.map(user => {
        const insight = customerInsights(shop, user.id, orders.get(user.id) ?? []);
        return { ...customerProfile(user, codes.get(user.id)), photoVersion: user.updated_at,
          segment: insight.segment, mostOrdered: insight.mostOrdered, device: byId.get('device-' + user.id) ?? null };
      }));
    }
    if (!result.data.nextPage || result.data.users.length < 100) return profiles;
  }
}

function mobileDevice(userAgent, model) {
  if (typeof userAgent !== 'string') return null;
  if (/iPhone/i.test(userAgent)) return 'iPhone';
  if (!/Android/i.test(userAgent) || !/Mobile/i.test(userAgent)) return null;
  const clean = typeof model === 'string' ? model.trim() : '';
  return /^[\p{L}\p{N}][\p{L}\p{N} _+.-]{1,39}$/u.test(clean) && clean !== 'K' ? 'Android · ' + clean : 'Android';
}

function fiscalAddonIds(state, fiscal, channel = 'delivery') {
  if (!fiscal?.enabled || !fiscal[channel]) return undefined;
  return paidAddonProducts(state).filter(product => addonFiscalReady(fiscal, product.id)).map(product => product.id);
}

function deliveryItems(state, cart, fiscal) {
  const entries = Object.entries(cart ?? {});
  if (!entries.length || entries.length > 40 || entries.some(([key, qty]) => key.length > 2048 || !Number.isSafeInteger(qty) || qty < 1 || qty > 100)) {
    throw failure(400, 'Confira os itens da sacola.');
  }
  let items;
  try { items = deliveryCartLines({ ...state, fiscalAddonIds: fiscalAddonIds(state, fiscal) }, cart); }
  catch { throw failure(409, 'Revise as opções dos itens da sacola.'); }
  if (items.length !== entries.length || items.some(item => !item.active || !item.valid)) throw failure(409, 'Revise os produtos disponíveis na sacola.');
  return items;
}

export default jsonHandler(async req => {
  const db = cloudDatabase();
  if (req.method === 'GET') {
    if (req.query.view === 'appearance') {
      return { mode: await loadAppearance(db), realtime: shopRealtime(null, false) };
    }
    const staff = req.query.view === 'staff';
    const user = await identity(db, req, staff);
    if (staff) requireOperator(user);
    const directory = staff && req.query.directory === '1';
    const provided = req.query.since;
    const known = !directory && typeof provided === 'string' && /^\d{1,9}$/.test(provided) ? Number(provided) : undefined;
    const operator = staff && isOperator(user);
    const parallelFiscal = staff && !operator && !directory && known === undefined;
    const [shop, earlyFiscal] = await Promise.all([loadShop(db, known), parallelFiscal ? fiscalConfig(db) : null]);
    let { revision, data, unchanged } = shop;
    if (unchanged) return { revision, unchanged: true };
    if (staff) {
      if (operator && !storeForTerminal(data, user.terminal.id) && storeForOperator(data, user)) {
        if ((await bindOperatorTerminal(db, user, user.terminal)).data) ({ revision, data } = await loadShop(db));
      }
      const scope = operator ? operatorTerminalScope(data, user) : null;
      if (directory) {
        const list = await customers(db, data);
        return { customers: isOperator(user) ? list.map(({ id, name, code }) => ({ id, name, code })) : list };
      }
      const compact = req.query.compact === '1';
      const [profiles, fiscal] = await Promise.all([compact ? null : customers(db, data), parallelFiscal ? earlyFiscal : fiscalConfig(db)]);
      const { partners, courierPayouts, coupons, suppliers, stores, storeShifts, storeInventory, ...operations } = data;
      const deliveryTeam = isOperator(user) && Object.fromEntries(Object.entries(partners)
        .filter(([, partner]) => partner.courier?.active).map(([id]) => [id, { courier: { active: true } }]));
      const inventory = scope && storeStockView(data, scope.store?.id, { empty: !scope.store });
      const view = scope ? { ...operations, products: inventory.products, ingredients: inventory.ingredients,
        orders: scope.orders, shift: scope.shift, shifts: scope.shifts,
        cashOperations: scope.cashOperations, cashMonths: {}, movements: [], partners: deliveryTeam,
        settings: { ...data.settings, operator: user.user_metadata.name, unit: scope.store?.name || '',
          cashScopeId: scope.id, storeId: scope.store?.id, deliveryCities: scope.store?.cities ?? [],
          deliveryOpen: scope.store?.deliveryOpen !== false } } : data;
      return { revision, realtime: shopRealtime(user, true), data: { ...view, ...(profiles && !isOperator(user) && { customers: profiles }), fiscalPdv: Boolean(fiscal?.enabled && fiscal.pdv),
        posFiscalAddonIds: fiscalAddonIds(data, fiscal, 'pdv') } };
    }
    const [codes, fiscal] = await Promise.all([customerCodes(db, user ? [user.id] : []), fiscalConfig(db)]);
    const requestedCity = typeof req.query.city === 'string' && req.query.city.length <= 70
      ? { city: req.query.city, state: req.query.uf } : undefined;
    const view = customerShop(data, user, codes.get(user?.id), requestedCity);
    if (fiscal?.enabled && fiscal.delivery) {
      view.settings.fiscalDelivery = { city: fiscal.city };
      view.fiscalAddonIds = fiscalAddonIds(data, fiscal);
    }
    return { revision, realtime: shopRealtime(user, false), data: view };
  }
  if (req.method !== 'POST') throw failure(405, 'Método não permitido.');
  const user = await identity(db, req);
  const body = req.body ?? {};
  if (['terminal-sale', 'terminal-operation'].includes(body.action)) {
    if (!isOperator(user)) throw failure(403, 'Use uma conta de operador.');
    await limitAction(db, req, 'terminal-transaction', { userId: user.id, limit: 60 });
    if (body.action === 'terminal-sale') return terminalSale(db, user, body);
    return terminalOperation(db, user, body);
  }
  if (isOperator(user) && body.action !== 'delivery-availability') throw failure(403, 'Esta operação não está disponível no PDV Windows.');
  if (body.action === 'appearance-mode') {
    requireStaff(user);
    if (!appearanceModes.includes(body.mode)) throw failure(400, 'Selecione um modo válido.');
    await limitAction(db, req, 'appearance-mode', { userId: user.id, limit: 20 });
    await changeShop(db, current => appearanceMode(current.settings.appearanceMode) === body.mode ? {} : {
      data: { ...current, settings: { ...current.settings, appearanceMode: body.mode } }
    });
    return { mode: body.mode };
  }
  if (body.action === 'profile-changed') {
    await limitAction(db, req, 'profile-changed', { userId: user.id, limit: 12 });
    await notifyProfile(db, user.id);
    return { updated: true };
  }
  if (body.action === 'marketing-preferences') {
    if (typeof body.marketing?.subscribed !== 'boolean') throw failure(400, 'Confira suas preferências de e-mail.');
    await limitAction(db, req, 'marketing-preferences', { userId: user.id, limit: 20 });
    const marketing = marketingPreferences(body.marketing);
    const { data, error } = await db.auth.admin.updateUserById(user.id, { user_metadata: { marketing } });
    if (error || !data?.user) throw failure(503, 'Não foi possível salvar suas preferências.');
    await notifyProfile(db, user.id);
    return { marketing: marketingPreferences(data.user.user_metadata?.marketing) };
  }
  if (body.action === 'coupon') {
    await limitAction(db, req, 'coupon', { userId: user.id, limit: 12, ipLimit: 60 });
    const [{ data }, fiscal] = await Promise.all([loadShop(db), fiscalConfig(db)]);
    const address = normalizeDeliveryAddress(body.deliveryAddress) ?? normalizeDeliveryAddress(user.user_metadata?.deliveryAddress);
    const store = storeForAddress(data, address);
    return quoteCoupon(data, user.id, body.code, subtotal(deliveryItems(storeStockView(data, store?.id), body.cart, fiscal)), data.settings.fee);
  }
  if (body.action === 'delivery-availability') {
    requireOperator(user);
    if (typeof body.open !== 'boolean') throw failure(400, 'Informe se o delivery deve ficar aberto ou fechado.');
    await limitAction(db, req, 'delivery-availability', { userId: user.id, limit: 30 });
    await changeShop(db, current => {
      if (isOperator(user)) {
        const { store } = operatorTerminalScope(current, user);
        if (!store) throw failure(409, 'Vincule este computador a uma loja em Lojas.');
        if (body.storeId !== store.id) throw failure(409, 'A loja deste computador mudou. Atualize e tente novamente.');
        if ((store.deliveryOpen !== false) === body.open) return {};
        return { data: { ...current, stores: { ...current.stores, [store.id]: { ...store, deliveryOpen: body.open } } } };
      }
      if ((current.settings.deliveryOpen !== false) === body.open) return {};
      return { data: { ...current, settings: { ...current.settings, deliveryOpen: body.open } } };
    });
    return { open: body.open };
  }
  if (body.action === 'admin') {
    requireStaff(user);
    await limitAction(db, req, 'shop-admin', { userId: user.id, limit: 90 });
    if (!Number.isInteger(body.revision) || !body.patch || typeof body.patch !== 'object') throw failure(400, 'Alteração inválida.');
    const current = await loadShop(db);
    if (current.revision !== body.revision || !await saveShop(db, current, updateAdminState(current.data, body.patch))) {
      throw failure(409, 'O caixa ou cardápio mudou em outro dispositivo. Os dados foram atualizados. Repita a operação.');
    }
    if (Array.isArray(body.patch.orders)) {
      const existing = new Set(current.data.orders.map(order => order.id));
      for (const order of body.patch.orders) {
        if (order.channel === 'PDV' && order.status === 'Concluído' && !existing.has(order.id)) scheduleFiscalOrder(db, order.id);
      }
    }
    return { revision: body.revision + 1 };
  }
  if (body.action !== 'checkout') throw failure(400, 'Operação inválida.');
  await limitAction(db, req, 'checkout', { userId: user.id, limit: 12, ipLimit: 60 });
  await mercadoConfig(db, 'online');
  const { cart, method, contact, onlineId } = body;
  const deliveryAddress = normalizeDeliveryAddress(body.deliveryAddress);
  const fiscal = await fiscalConfig(db);
  const cpf = fiscalCpf(body.fiscalCpf);
  if (fiscal?.enabled && fiscal.delivery && (!cpf || deliveryAddress?.state !== 'GO' || !deliveryAddress?.postalCode
    || deliveryAddress?.city.localeCompare(fiscal.city, 'pt-BR', { sensitivity: 'base' }) !== 0)) {
    throw failure(400, `Informe o CPF para a nota fiscal e um endereço completo em ${fiscal.city}, GO.`);
  }
  const address = deliveryAddress ? deliveryAddressText(deliveryAddress) : typeof body.address === 'string' ? body.address.trim() : '';
  if (typeof onlineId !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(onlineId)
    || (Object.hasOwn(body, 'deliveryAddress') && !deliveryAddress)
    || (!deliveryAddress && (!address || address.length > 300))
    || typeof contact?.name !== 'string' || !contact.name.trim() || contact.name.length > 120
    || typeof contact?.phone !== 'string' || !/^\d{10,11}$/.test(contact.phone.replace(/\D/g, ''))) {
    throw failure(400, 'Confira a sacola e os dados de entrega.');
  }
  const result = await changeShop(db, current => {
    const existing = current.orders.find(order => order.onlinePayment?.id === onlineId);
    if (existing) {
      if (existing.customerId !== user.id) throw failure(409, 'Este identificador já foi usado.');
      return { order: existing };
    }
    const store = resolveDeliveryStore(current, deliveryAddress);
    if (current.orders.filter(order => order.customerId === user.id && awaitingDeliveryPayment(order)).length >= 3) {
      throw failure(409, 'Você já tem três pedidos aguardando pagamento. Acompanhe ou cancele um deles no histórico.');
    }
    const items = deliveryItems(storeStockView(current, store?.id), cart, fiscal);
    const base = subtotal(items);
    const coupon = couponCode(body.coupon) ? quoteCoupon(current, user.id, body.coupon, base, current.settings.fee) : null;
    if (coupon && coupon.discount !== body.couponDiscount) throw failure(409, 'O desconto mudou. Aplique novamente o cupom para conferir o total.');
    if (body.expectedTotal !== undefined && body.expectedTotal !== base + current.settings.fee - (coupon?.discount ?? 0)) {
      throw failure(409, 'O total mudou. Confira o resumo atualizado antes de pagar.');
    }
    return registerOrder(current, { channel: 'Delivery', method, items, address, deliveryAddress, contact, onlineId, storeId: store?.id,
      customerId: user.id, fee: current.settings.fee, referralCode: body.referralCode,
      visitId: !isStaff(user) ? deliveryVisitId(body.visitId) : undefined,
      discount: coupon?.discount, couponCode: coupon?.code,
      fiscalCpf: fiscal?.enabled && fiscal.delivery ? cpf : undefined });
  });
  if (result.error) throw failure(409, result.error);
  const device = mobileDevice(req.headers['user-agent'], body.deviceModel);
  if (device) await writeGateway(db, 'config', 'device-' + user.id, { label: device }).catch(() => {});
  return { order: customerShop({ orders: [result.order], products: [], addons: [], settings: {} }, user).orders[0] };
});
