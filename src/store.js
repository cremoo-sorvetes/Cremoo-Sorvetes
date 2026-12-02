import { withDemoCatalog } from './demo-catalog.js';
import { onlineMethods } from './delivery-payment.js';
import { hasCost, receiveUnits } from './inventory-cost.js';

export const categories = ['Sorvetes', 'Potes', 'Milkshakes', 'Picolés', 'Bebidas'];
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
  const idPrefix = search.replaceAll('-', '');
  return customers.filter(customer => {
    const name = searchText(customer.name);
    return words.every(word => name.includes(word))
      || (idPrefix && customer.id.toLowerCase().replaceAll('-', '').startsWith(idPrefix));
  }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

const catalog = [
  ['Pote CREMO Amarena', 'CRE-01', 'Potes', 3290, 24, 'amarena', 'Sorvete cremoso com calda de amarena. Pote de 500 ml.'],
  ['Milkshake de Morango', 'CRE-02', 'Milkshakes', 1990, 18, 'shake', 'Batido na hora com sorvete de morango.'],
  ['Copinho Duo Especial', 'CRE-03', 'Sorvetes', 1690, 30, 'duo', 'Bolas de chocolate e morango no copinho.'],
  ['1 Bola Copo', 'CRE-04', 'Sorvetes', 900, 30, 'one', 'Uma bola de sorvete servida no copo.'],
  ['Cascão Especial', 'CRE-05', 'Sorvetes', 1450, 12, 'cone', 'Cascão crocante com três bolas de sorvete.'],
  ['Pote 1L', 'CRE-06', 'Potes', 3990, 8, 'liter', 'Um litro de sorvete para compartilhar.'],
  ['Sundae Especial', 'CRE-07', 'Sorvetes', 1600, 10, 'sundae', 'Sorvete cremoso com cobertura de chocolate.'],
  ['Cascão Simples', 'CRE-08', 'Sorvetes', 1100, 3, 'simple', 'Cascão crocante com uma bola de creme.'],
  ['Picolé de Morango', 'CRE-09', 'Picolés', 650, 16, '', 'Picolé refrescante de morango.'],
  ['Água mineral', 'CRE-10', 'Bebidas', 500, 4, '', 'Garrafa de 500 ml.']
];

export const initialData = {
  products: catalog.map(([name, sku, category, price, stock, photo, description], index) => ({
    id: sku, name, sku, category, price, stock, minimum: 5, photo, description, active: true, featured: index < 3
  })),
  orders: [], shifts: [], cashMonths: {}, movements: [], cashOperations: [], suppliers: [], customers: [], addons: [], cart: {}, posCart: {},
  session: null, address: '', posCustomerId: null,
  settings: { name: 'CREMOO', unit: 'Centro', operator: 'Mariana', fee: 500 },
  shift: null
};

export const storageKey = 'cremoo-v2';
export const isDelivery = order => order.channel === 'Delivery';
export const isPendingDelivery = order => isDelivery(order) && order.status === 'Recebido';
export const awaitingDeliveryPayment = order => isDelivery(order) && Boolean(order.onlinePayment) && order.status === 'Aguardando pagamento';
export const visibleToStore = order => !order.onlinePayment || order.onlinePayment.state === 'paid';

export function readData() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(storageKey));
  } catch {
    saved = null;
  }
  return withDemoCatalog({ ...initialData, ...saved });
}

export const cartKeyFor = (id, sizeId = '', addonIds = []) => sizeId || addonIds.length
  ? JSON.stringify([id, sizeId, [...addonIds].sort()]) : id;

export const availableAddons = (product, addons) => addons.filter(addon => addon.active && product.addonIds?.includes(addon.id));
export const startingPrice = product => product.sizes?.length
  ? Math.min(...product.sizes.map(size => size.price)) : product.price;

export const cartLines = (products, cart, addons = []) => Object.entries(cart).flatMap(([key, qty]) => {
  const [id, sizeId = '', addonIds = []] = key.startsWith('[') ? JSON.parse(key) : [key];
  const product = products.find(item => item.id === id);
  if (!product) return [];
  const size = product.sizes?.find(item => item.id === sizeId);
  const extras = availableAddons(product, addons).filter(item => addonIds.includes(item.id));
  const valid = Boolean(product.sizes?.length) === Boolean(size)
    && (!sizeId || Boolean(size)) && extras.length === addonIds.length;
  return [{
    ...product, key, qty, sizeId, addonIds, valid,
    photo: size?.photo || product.photo,
    choices: [size?.name, ...extras.map(item => item.name)].filter(Boolean),
    price: (size?.price ?? product.price) + extras.reduce((sum, item) => sum + item.price, 0)
  }];
});

export const reservedQuantity = (lines, id) => lines.reduce((total, line) => line.id === id ? total + line.qty : total, 0);

export function registerOrder(data, { channel, items, method, payments, discount = 0, fee = 0, address = '', customerId = null, contact = null, onlineId }) {
  if (items.some(item => item.valid === false)) return { error: 'Uma personalização mudou. Remova o item e escolha as opções novamente.' };
  if (!items.length || items.some(item => !item.active || reservedQuantity(items, item.id) > item.stock)) return { error: 'Revise as quantidades disponíveis antes de continuar.' };
  const pos = channel === 'PDV';
  if (pos && !data.shift) return { error: 'Abra o caixa para registrar vendas.' };
  const total = subtotal(items) - discount + fee;
  const online = channel === 'Delivery' && Boolean(onlineId);
  if (online && (!Object.hasOwn(onlineMethods, method) || !Number.isSafeInteger(total) || total <= 0)) return { error: 'Confira a forma de pagamento e o total do pedido.' };
  if (pos && !methods.includes(method) && !externalMethods.includes(method)) return { error: 'Selecione uma forma de pagamento válida.' };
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
    ...(customer && { customerName: customer.name }),
    shiftId: pos ? data.shift.id : null,
    status: pos ? 'Concluído' : online ? 'Aguardando pagamento' : 'Recebido',
    total,
    ...(online && { onlinePayment: { id: onlineId, state: 'new' } }),
    ...(payments && { payments: payments.map(({ method, amount }) => ({ method, amount })) }),
    items: items.map(({ id, key, name, qty, price, sizeId, addonIds, choices }) => {
      const cost = data.products.find(product => product.id === id)?.unitCost;
      return { id, key, name, qty, price, sizeId, addonIds, choices, ...(hasCost(cost) && { unitCost: cost }) };
    })
  };
  const products = data.products.map(product => {
    const sold = reservedQuantity(items, product.id);
    return sold ? { ...product, stock: product.stock - sold } : product;
  });
  const movements = items.map(item => ({ id: crypto.randomUUID(), product: item.name, qty: -item.qty, note: `Pedido #${id}`, created }));
  return {
    order,
    data: {
      ...data, products, orders: [order, ...data.orders], movements: [...movements, ...data.movements],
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
  const products = data.products.map(product => order.items.reduce((current, item) =>
    item.id === product.id ? receiveUnits(current, item.qty, item.unitCost) : current, product));
  const movements = order.items.map(item => ({
    id: crypto.randomUUID(), product: item.name, qty: item.qty, note: `Reserva liberada · Pedido #${order.id}`, created: new Date().toISOString()
  }));
  return { ...data, orders, products, movements: [...movements, ...data.movements] };
}

export async function passwordKey(password, salt) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: 210000 }, key, 256);
  return Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, '0')).join('');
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
