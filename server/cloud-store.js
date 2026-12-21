import { createClient } from '@supabase/supabase-js';
import { isDeepStrictEqual } from 'node:util';
import { initialData, posCollections } from '../src/store.js';
import { findProfileAvatar } from '../src/profile-avatars.js';
import { deliveryAddressText, normalizeDeliveryAddress } from '../src/delivery-address.js';
import { failure } from './cash-gateway.js';
import { availableAddonStock, availableStock, ingredientUnits } from '../src/recipe-stock.js';
import { packageUnits, productStockMode } from '../src/inventory-cost.js';
import { deliveryOnRoute, partnerAccount } from '../src/partner-program.js';
import { courierCode, paidDelivery } from './courier.js';
import { marketingPreferences } from '../src/marketing-preferences.js';
import { protectRequest } from './request-limits.js';
import { paidAddonProducts } from '../src/paid-addons.js';
import { notifyShopConfig, publishShopSignals, shopWriteSignals } from './shop-signals.js';
import { pointInProgress } from '../src/point-methods.js';
import { isOperator, requireTerminal } from './terminals.js';
import { publicAreas, storeForAddress } from './store-scope.js';
import { appearanceMode } from '../src/appearance.js';
import { storeStockView } from '../src/store-inventory.js';

export async function loadAppearance(db) {
  const { data, error } = await db.from('cremoo_shop')
    .select('mode:data->settings->>appearanceMode').eq('id', 1).single();
  if (error) throw failure(503, 'Não foi possível consultar a aparência da loja.');
  return appearanceMode(data.mode);
}

const adminFields = ['products', 'ingredients', 'addons', 'orders', 'shift', 'shifts', 'cashMonths', 'movements', 'cashOperations', 'suppliers', 'settings', 'hiddenPosCollections'];
const storedFields = [...adminFields, 'partners', 'courierPayouts', 'coupons', 'stores', 'storeShifts', 'storeInventory'];

export function cloudDatabase(env = process.env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw failure(503, 'A conexão com o banco da loja ainda não foi configurada.');
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function identity(db, req, required = true, enrollment = false) {
  if (req.headers.authorization && (typeof req.headers.authorization !== 'string' || !/^Bearer [^\s]+$/.test(req.headers.authorization))) {
    throw failure(401, 'Entre na sua conta para continuar.');
  }
  const token = req.headers.authorization?.match(/^Bearer ([^\s]+)$/)?.[1];
  if (!token && !required) return null;
  if (!token) throw failure(401, 'Entre na sua conta para continuar.');
  const { data, error } = await db.auth.getUser(token);
  if (error && ![400, 401, 403, 404, 422].includes(error.status)) {
    throw failure(503, 'O serviço de login está temporariamente indisponível.');
  }
  if (error || !data?.user) throw failure(401, 'Sua sessão expirou. Entre novamente.');
  if (isOperator(data.user) && !enrollment) data.user.terminal = await requireTerminal(db, req, data.user);
  return data.user;
}

export const isStaff = user => user?.app_metadata?.cremoo_role === 'admin';

export function requireStaff(user) {
  if (!isStaff(user)) throw failure(403, 'Esta página é exclusiva da equipe da loja.');
}

export async function loadShop(db, knownRevision) {
  const query = db.from('cremoo_shop').select('revision,data').eq('id', 1);
  const conditional = Number.isSafeInteger(knownRevision) && knownRevision >= 0;
  const { data, error } = await (conditional ? query.neq('revision', knownRevision).maybeSingle() : query.single());
  if (error) throw failure(503, 'A loja está indisponível. Verifique a configuração do banco.');
  if (!data && conditional) return { unchanged: true, revision: knownRevision };
  return { revision: data.revision, data: { ...structuredClone(initialData), ...data.data } };
}

export async function saveShop(db, current, data) {
  const state = Object.fromEntries(storedFields.map(key => [key, data[key]]));
  const { revision } = current;
  const response = await db.from('cremoo_shop').update({ revision: revision + 1, data: state })
    .eq('id', 1).eq('revision', revision).select('revision').maybeSingle();
  if (response.error) throw failure(503, 'O banco da loja não confirmou a gravação.');
  if (response.data) await publishShopSignals(db, shopWriteSignals(current.data, data));
  return Boolean(response.data);
}

export async function changeShop(db, update) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await loadShop(db);
    const result = await update(current.data);
    if (!result.data || await saveShop(db, current, result.data)) return result;
  }
  throw failure(409, 'O estoque ou pedidos mudaram em outro dispositivo. Tente novamente.');
}

export async function customerCodes(db, ids) {
  if (!ids.length) return new Map();
  const { data, error } = await db.from('cremoo_customer_codes').select('user_id,code').in('user_id', ids);
  if (error) throw failure(503, 'Não foi possível consultar os códigos dos clientes.');
  return new Map(data.map(({ user_id, code }) => [user_id, String(code).padStart(4, '0')]));
}

export function customerProfile(user, code, includeDeliveryAddress = false) {
  if (!user) return null;
  const fields = user.user_metadata ?? {};
  const field = (key, length) => typeof fields[key] === 'string' ? fields[key].slice(0, length) : '';
  const avatar = fields.avatar === 'photo' ? 'photo' : findProfileAvatar(fields.avatar)?.id;
  const deliveryAddress = includeDeliveryAddress ? normalizeDeliveryAddress(fields.deliveryAddress) : null;
  return {
    id: user.id, code, email: user.email, name: field('name', 120) || user.email || 'Cliente', phone: field('phone', 30),
    address: deliveryAddress ? deliveryAddressText(deliveryAddress) : field('address', 300), deliveryAddress, avatar,
    ...(includeDeliveryAddress && { marketing: marketingPreferences(fields.marketing) })
  };
}

export function customerShop(state, user, code, requestedCity) {
  const profile = customerProfile(user, code, true);
  const settings = state.settings;
  const selected = storeForAddress(state, requestedCity ?? profile?.deliveryAddress);
  const stores = selected ? [selected] : Object.values(state.stores ?? {});
  const openStores = selected ? stores : stores.filter(store => store.deliveryOpen !== false);
  const inventories = (openStores.length ? openStores : stores).map(store => storeStockView(state, store.id));
  if (!inventories.length) inventories.push(state);
  const available = (product, size) => Math.max(...inventories.map(inventory => availableStock(inventory, product, [], size)));
  const addonAvailable = addon => addon.recipe?.length ? Math.max(...inventories.map(inventory => availableAddonStock(inventory, addon))) : undefined;
  const publicAddons = state.addons.filter(addon => addon.active);
  const publicAddonIds = new Set(publicAddons.map(addon => addon.id));
  return {
    ingredients: null,
    hiddenPosCollections: state.hiddenPosCollections ?? [],
    products: state.products.filter(item => item.active).map(({ unitCost, minimum, recipe, sizes, preparation, ingredientIds, catalogReview, ...item }) => {
      const product = { ...item, unitCost, recipe, sizes };
      const stock = available(product);
      return {
        ...item, stockMode: productStockMode(product), stock: stock === Infinity ? null : stock,
        ...(sizes && { sizes: sizes.map(({ recipe, ...size }) => {
          const stock = available(product, { ...size, recipe });
          return { ...size, stock: stock === Infinity ? null : stock };
        }) })
      };
    }),
    addons: publicAddons.map(({ recipe, ingredientIds, ...addon }) => ({ ...addon, stock: addonAvailable({ recipe }) })),
    paidAddons: paidAddonProducts(state).filter(item => publicAddonIds.has(item.standaloneAddonId))
      .map(({ photo, recipe, stock, ...item }) => item),
    orders: user ? state.orders.filter(order => order.channel === 'Delivery' && order.customerId === user.id)
      .map(({ items, referral, courier, fiscalCpf, visitId, inventoryStoreId, ...order }) => ({
        ...order,
        ...(courier && courier.userId !== user.id && order.status === deliveryOnRoute && paidDelivery(order)
          && { deliveryCode: courierCode(order, 'delivery') }),
        items: items.map(({ unitCost, stockUses, preparation, ...item }) => item)
      })) : [],
    customers: profile ? [profile] : [],
    myPartner: user ? partnerAccount(state, user.id) : null,
    settings: { name: settings.name, unit: settings.unit, fee: settings.fee, deliveryOpen: settings.deliveryOpen !== false,
      appearanceMode: appearanceMode(settings.appearanceMode), deliveryAreas: publicAreas(state) }
  };
}

export function updateAdminState(current, patch) {
  const fields = Object.fromEntries(adminFields.filter(key => Object.hasOwn(patch, key)).map(key => [key, patch[key]]));
  if (Object.hasOwn(fields, 'orders') && (!Array.isArray(fields.orders)
    || !isDeepStrictEqual(fields.orders.filter(order => order?.channel === 'Delivery'), current.orders.filter(order => order.channel === 'Delivery')))) {
    throw failure(409, 'Atualize o delivery pelas operações do pedido.');
  }
  if (Object.hasOwn(fields, 'shift') && !fields.shift && current.shift
    && current.orders.some(order => order.shiftId === current.shift.id && pointInProgress(order))) {
    throw failure(409, 'Concilie a cobrança da Point antes de fechar o caixa.');
  }
  if (fields.settings) fields.settings = { ...fields.settings, deliveryOpen: current.settings.deliveryOpen !== false,
    appearanceMode: appearanceMode(current.settings.appearanceMode) };
  if (Object.hasOwn(fields, 'products') && (!Array.isArray(fields.products) || fields.products.some(product =>
    !product || product.preparation != null && (typeof product.preparation !== 'string' || product.preparation.length > 600)))) {
    throw failure(400, 'Confira as instruções de preparo dos produtos.');
  }
  if (fields.products) fields.products = fields.products.map(product => product.archivedAt && product.active ? { ...product, active: false } : product);
  if (Object.hasOwn(fields, 'addons') && (!Array.isArray(fields.addons) || fields.addons.some(addon =>
    !addon || addon.retailPrice != null && (!Number.isSafeInteger(addon.retailPrice) || addon.retailPrice < 1)))) {
    throw failure(400, 'Confira o preço avulso dos acompanhamentos.');
  }
  if (Object.hasOwn(fields, 'ingredients')) {
    const rows = fields.ingredients;
    if (!Array.isArray(rows) || rows.some(item => !item?.id || !item.name || !ingredientUnits.includes(item.unit)
      || !Number.isSafeInteger(item.stock) || item.stock < 0 || !Number.isSafeInteger(item.minimum) || item.minimum < 0
      || (item.unitsPerPack != null && !packageUnits(item, 'pack')) || (item.packsPerBox != null && !packageUnits(item, 'box')))
      || new Set(rows.map(item => item.id)).size !== rows.length) {
      throw failure(400, 'Confira as unidades e os saldos dos insumos.');
    }
  }
  if (Object.hasOwn(fields, 'hiddenPosCollections')) {
    if (!Array.isArray(fields.hiddenPosCollections)) throw failure(400, 'Configuração de coleções inválida.');
    fields.hiddenPosCollections = posCollections.filter(name => fields.hiddenPosCollections.includes(name));
  }
  return { ...current, ...fields };
}

export async function readGateway(db, kind, id) {
  const { data, error } = await db.from('cremoo_gateway').select('data').eq('kind', kind).eq('id', id).maybeSingle();
  if (error) throw failure(503, 'A configuração de pagamento está indisponível.');
  return data?.data ?? null;
}

export async function writeGateway(db, kind, id, data, insert = false) {
  const row = { kind, id, data };
  const table = db.from('cremoo_gateway');
  const response = await (insert ? table.insert(row) : table.upsert(row));
  if (insert && response.error?.code === '23505') return false;
  if (response.error) throw failure(503, 'Não foi possível gravar o pagamento.');
  if (kind === 'config') await notifyShopConfig(db, id);
  return true;
}

export function jsonHandler(work) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      protectRequest(req);
      const data = await work(req);
      return res.status(200).json(data);
    } catch (error) {
      if (error.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
      return res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível concluir a operação.' });
    }
  };
}
