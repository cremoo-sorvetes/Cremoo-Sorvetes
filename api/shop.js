import { cartLines, registerOrder } from '../src/store.js';
import { deliveryAddressText, normalizeDeliveryAddress } from '../src/delivery-address.js';
import { failure } from '../server/cash-gateway.js';
import { changeShop, cloudDatabase, customerCodes, customerProfile, customerShop, identity, isStaff, jsonHandler, loadShop, requireStaff, saveShop, updateAdminState } from '../server/cloud-store.js';

async function customers(db) {
  const profiles = [];
  for (let page = 1; ; page++) {
    const result = await db.auth.admin.listUsers({ page, perPage: 100 });
    if (result.error) throw failure(503, 'Não foi possível consultar os clientes.');
    const users = result.data.users.filter(user => !user.is_anonymous && !isStaff(user));
    const codes = await customerCodes(db, users.map(user => user.id));
    profiles.push(...users.map(user => ({ ...customerProfile(user, codes.get(user.id)), photoVersion: user.updated_at })));
    if (!result.data.nextPage || result.data.users.length < 100) return profiles;
  }
}

export default jsonHandler(async req => {
  const db = cloudDatabase();
  if (req.method === 'GET') {
    const staff = req.query.view === 'staff';
    const user = await identity(db, req, staff);
    if (staff) requireStaff(user);
    const { revision, data } = await loadShop(db);
    if (staff) return { revision, data: { ...data, customers: await customers(db) } };
    const codes = await customerCodes(db, user ? [user.id] : []);
    return { data: customerShop(data, user, codes.get(user?.id)) };
  }
  if (req.method !== 'POST') throw failure(405, 'Método não permitido.');
  const user = await identity(db, req);
  const body = req.body ?? {};
  if (body.action === 'admin') {
    requireStaff(user);
    if (!Number.isInteger(body.revision) || !body.patch || typeof body.patch !== 'object') throw failure(400, 'Alteração inválida.');
    const current = await loadShop(db);
    if (current.revision !== body.revision || !await saveShop(db, body.revision, updateAdminState(current.data, body.patch))) {
      throw failure(409, 'O caixa ou cardápio mudou em outro dispositivo. Os dados foram atualizados. Repita a operação.');
    }
    return { revision: body.revision + 1 };
  }
  if (body.action !== 'checkout') throw failure(400, 'Operação inválida.');
  const { cart, method, contact, onlineId } = body;
  const deliveryAddress = normalizeDeliveryAddress(body.deliveryAddress);
  const address = deliveryAddress ? deliveryAddressText(deliveryAddress) : typeof body.address === 'string' ? body.address.trim() : '';
  const entries = Object.entries(cart ?? {});
  if (typeof onlineId !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(onlineId)
    || (Object.hasOwn(body, 'deliveryAddress') && !deliveryAddress)
    || (!deliveryAddress && (!address || address.length > 300))
    || typeof contact?.name !== 'string' || !contact.name.trim() || contact.name.length > 120
    || typeof contact?.phone !== 'string' || !/^\d{10,11}$/.test(contact.phone.replace(/\D/g, ''))
    || !entries.length || entries.length > 40 || entries.some(([key, qty]) => key.length > 2048 || !Number.isSafeInteger(qty) || qty < 1 || qty > 100)) {
    throw failure(400, 'Confira a sacola e os dados de entrega.');
  }
  const result = await changeShop(db, current => {
    const existing = current.orders.find(order => order.onlinePayment?.id === onlineId);
    if (existing) {
      if (existing.customerId !== user.id) throw failure(409, 'Este identificador já foi usado.');
      return { order: existing };
    }
    let items;
    try { items = cartLines(current.products, cart, current.addons); }
    catch { return { error: 'Revise as opções dos itens da sacola.' }; }
    if (items.length !== entries.length) return { error: 'Alguns produtos da sacola saíram do cardápio.' };
    return registerOrder(current, { channel: 'Delivery', method, items, address, deliveryAddress, contact, onlineId,
      customerId: user.id, fee: current.settings.fee, referralCode: body.referralCode });
  });
  if (result.error) throw failure(409, result.error);
  return { order: customerShop({ orders: [result.order], products: [], addons: [], settings: {} }, user).orders[0] };
});
