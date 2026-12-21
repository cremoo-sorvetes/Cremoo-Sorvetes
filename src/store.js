import { onlineMethods } from './delivery-payment.js';
import { hasCost } from './inventory-cost.js';
import { applyStockUses, lastStockUses, stockCost, stockPlan } from './recipe-stock.js';
import { orderReferral } from './partner-program.js';
import { pointInProgress, pointMethods } from './point-methods.js';
import { brandName } from './brand.js';
import { paidAddonCollection, paidAddonProducts } from './paid-addons.js';
import { commitStoreStock, storeStockView } from './store-inventory.js';

export const categories = ['Sorvetes', 'Açaí', 'Potes', 'Milkshakes', 'Picolés', 'Bebidas'];
export const posCollections = ['Todos', 'Favoritos', ...categories, paidAddonCollection];
export const methods = ['Pix', 'Cartão', 'Dinheiro'];
export const externalMethods = ['PIX Externo', 'Crédito Externo', 'Débito Externo'];
export const orderPayments = order => order.payments ?? [{ method: order.method || 'Não informado', amount: order.total }];
export const money = cents => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const date = value => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
export const searchText = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
export const quantity = items => items.reduce((total, item) => total + item.qty, 0);
export const subtotal = items => items.reduce((total, item) => total + item.qty * item.price, 0);

export function searchCustomers(customers, query) {
  const search = searchText(query);
  const words = search.split(/\s+/);
  const code = search.replace(/^#\s*/, '');
  return customers.filter(customer => {
    const name = searchText(customer.name);
    return words.every(word => name.includes(word))
      || (/^\d{1,4}$/.test(code) && customer.code?.startsWith(code));
  }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export const initialData = {
  products: [], ingredients: [],
  orders: [], shifts: [], cashMonths: {}, movements: [], cashOperations: [], suppliers: [], customers: [], addons: [], cart: {}, posCart: {},
  session: null, deliveryAddress: null, posCustomerId: null,
  hiddenPosCollections: [],
  partners: {}, courierPayouts: [], stores: {}, storeShifts: {}, storeInventory: {},
  settings: { name: brandName, unit: '', operator: '', fee: 0, deliveryOpen: true, appearanceMode: 'current' },
  shift: null
};

export const isDelivery = order => order.channel === 'Delivery';
export const isPendingDelivery = order => isDelivery(order) && order.status === 'Recebido';
export const awaitingDeliveryPayment = order => isDelivery(order) && Boolean(order.onlinePayment) && order.status === 'Aguardando pagamento';
export const visibleToStore = order => (!order.onlinePayment || order.onlinePayment.state === 'paid')
  && (!order.pointPayment || order.pointPayment.state === 'paid');

export const cartKeyFor = (id, sizeId = '', addonIds = []) => sizeId || addonIds.length
  ? JSON.stringify([id, sizeId, [...addonIds].sort()]) : id;

export const availableAddons = (product, addons) => addons.filter(addon => addon.active && product.addonIds?.includes(addon.id));
export const hasProductOptions = (product, addons) => Boolean(product.sizes?.length || product.optionGroups?.length || availableAddons(product, addons).length);

export function invalidOptionGroup(product, addonIds) {
  return product.optionGroups?.find(group => {
    const count = addonIds.filter(id => group.addonIds.includes(id)).length;
    return count < group.min || count > group.max;
  });
}
export const startingPrice = product => product.sizes?.length
  ? Math.min(...product.sizes.map(size => size.price)) : product.price;

export function addonSurcharge(product, addonIds) {
  return (product.optionGroups ?? []).reduce((sum, group) => {
    if (!Number.isSafeInteger(group.includedCount) || group.includedCount < 0
      || !Number.isSafeInteger(group.extraPrice) || group.extraPrice <= 0) return sum;
    const count = addonIds.filter(id => group.addonIds.includes(id)).length;
    return sum + Math.max(0, count - group.includedCount) * group.extraPrice;
  }, 0);
}

export const cartLines = (products, cart, addons = []) => Object.entries(cart).flatMap(([key, qty]) => {
  const [id, sizeId = '', addonIds = []] = key.startsWith('[') ? JSON.parse(key) : [key];
  const product = products.find(item => item.id === id);
  if (!product) return [];
  const size = product.sizes?.find(item => item.id === sizeId);
  const extras = availableAddons(product, addons).filter(item => addonIds.includes(item.id));
  const valid = Boolean(product.sizes?.length) === Boolean(size)
    && (!sizeId || Boolean(size)) && extras.length === addonIds.length && !invalidOptionGroup(product, addonIds);
  const surcharge = addonSurcharge(product, extras.map(item => item.id));
  return [{
    ...product, key, qty, sizeId, addonIds, valid, selectedSize: size, addonSurcharge: surcharge,
    photo: size?.photo || product.photo,
    choices: [size?.name, ...extras.map(item => item.name)].filter(Boolean),
    price: (size?.price ?? product.price) + extras.reduce((sum, item) => sum + item.price, surcharge)
  }];
});

export function deliveryCartLines(data, cart = data.cart) {
  return cartLines([...data.products, ...paidAddonProducts(data)], cart, data.addons);
}

export function posProducts(data) {
  return [...data.products, ...paidAddonProducts({ ...data, fiscalAddonIds: data.posFiscalAddonIds })];
}

export function posCartLines(data, cart = data.posCart) {
  return cartLines(posProducts(data), cart, data.addons);
}

export function registerOrder(data, { channel, items, method, payments, discount = 0, fee = 0, address = '', deliveryAddress, customerId = null, contact = null, onlineId, referralCode, fiscalCpf, couponCode, visitId, pointPayment, storeId }) {
  if (items.some(item => item.valid === false)) return { error: 'Uma personalização mudou. Remova o item e escolha as opções novamente.' };
  const inventoryStoreId = storeId && Object.hasOwn(data.stores ?? {}, storeId) ? storeId : undefined;
  const inventory = storeStockView(data, inventoryStoreId);
  const pos = channel === 'PDV';
  const plan = stockPlan(inventory, items, { allowShortage: pos && Boolean(inventoryStoreId) });
  if (!items.length || !plan || items.some(item => !item.active)) return { error: 'Algum produto ou insumo está indisponível. Revise os itens e as quantidades.' };
  if (pos && !data.shift) return { error: 'Abra o caixa para registrar vendas.' };
  if (pos && !pointPayment && data.orders.some(order => order.shiftId === data.shift.id && pointInProgress(order))) {
    return { error: 'Concilie a cobrança da Point antes de registrar outra venda.' };
  }
  const total = subtotal(items) - discount + fee;
  const online = channel === 'Delivery' && Boolean(onlineId);
  if (online && (!Object.hasOwn(onlineMethods, method) || !Number.isSafeInteger(total) || total <= 0)) return { error: 'Confira a forma de pagamento e o total do pedido.' };
  const referral = online && orderReferral(data, referralCode, customerId, total - fee);
  if (pos && !(pointPayment ? Object.hasOwn(pointMethods, method) : methods.includes(method) || externalMethods.includes(method))) {
    return { error: 'Selecione uma forma de pagamento válida.' };
  }
  if (payments != null && (!pos || method === 'Dinheiro' || !Array.isArray(payments) || payments.length !== 2
    || payments.some(payment => !Number.isSafeInteger(payment?.amount) || payment.amount <= 0)
    || !payments.some(payment => payment.method === 'Dinheiro') || !payments.some(payment => payment.method === method)
    || payments.reduce((sum, payment) => sum + payment.amount, 0) !== total)) {
    return { error: 'Confira a divisão do pagamento em dinheiro e o total da venda.' };
  }
  const customer = pos && customerId ? data.customers.find(item => item.id === customerId) : null;
  if (pos && customerId && !customer) return { error: 'O cliente vinculado não está disponível. Escolha outro ou remova o vínculo.' };
  const created = new Date().toISOString();
  const id = (data.orders[0]?.id ?? 4800) + 1;
  const order = {
    id, created, channel, method, address, customerId, contact, fee, discount,
    ...(storeId && { storeId }),
    ...(inventoryStoreId && { inventoryStoreId }),
    ...(couponCode && { couponCode }),
    ...(deliveryAddress && { deliveryAddress }),
    ...(fiscalCpf && { fiscalCpf }),
    ...(referral && { referral }),
    ...(customer && { customerName: customer.name, customerCode: customer.code }),
    shiftId: pos ? data.shift.id : null,
    status: online || pointPayment ? 'Aguardando pagamento' : pos ? 'Concluído' : 'Recebido',
    total,
    ...(online && { onlinePayment: { id: onlineId, state: 'new' } }),
    ...(pointPayment && { pointPayment }),
    ...(online && visitId && { visitId }),
    ...(payments && { payments: payments.map(({ method, amount }) => ({ method, amount })) }),
    items: items.map(({ id, key, name, qty, price, sizeId, addonIds, choices, preparation }, index) => {
      const stockUses = plan[index].uses;
      const cost = stockCost(items[index], stockUses);
      return { id, key, name, qty, price, sizeId, addonIds, choices, stockUses,
        ...(typeof preparation === 'string' && preparation.trim() && { preparation: preparation.trim().slice(0, 600) }),
        ...(hasCost(cost) && { unitCost: cost }) };
    })
  };
  return {
    order,
    data: {
      ...data, ...commitStoreStock(data, inventory, applyStockUses(inventory, plan, -1, `Pedido #${id}`, created), inventoryStoreId), orders: [order, ...data.orders],
      ...(pos ? { posCart: {}, posCustomerId: null } : { cart: {} })
    }
  };
}

export function applyOnlinePayment(data, id, payment) {
  const order = data.orders.find(item => item.onlinePayment?.id === id && awaitingDeliveryPayment(item));
  if (!order || !['new', 'starting', 'pending', 'paid', 'cancelled', 'expired', 'failed'].includes(payment.state)) return null;
  if (payment.state === 'new' || (payment.state === order.onlinePayment.state && payment.url === order.onlinePayment.url)) return null;
  const release = ['cancelled', 'expired', 'failed'].includes(payment.state);
  const status = release ? 'Cancelado' : payment.state === 'paid' ? 'Recebido' : order.status;
  const orders = data.orders.map(item => item === order ? { ...item, status, onlinePayment: { ...payment, id } } : item);
  if (!release) return { ...data, orders };
  return { ...data, orders, ...releaseOrderStock(data, order) };
}

export function releaseOrderStock(data, order) {
  const entries = order.items.map(item => ({ uses: lastStockUses(item), qty: item.qty }));
  const inventory = storeStockView(data, order.inventoryStoreId);
  const updated = applyStockUses(inventory, entries, 1, `Reserva liberada · Pedido #${order.id}`, new Date().toISOString());
  return commitStoreStock(data, inventory, updated, order.inventoryStoreId);
}

export function exportCsv(filename, rows) {
  const csv = rows.map(row => row.map(value => {
    const string = String(value ?? '');
    const safe = typeof value === 'string' && /^[\s]*[=+@-]/.test(string) ? "'" + string : string;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
