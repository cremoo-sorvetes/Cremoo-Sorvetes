import { createHmac, timingSafeEqual } from 'node:crypto';
import { failure } from './cash-gateway.js';
import { normalizeDeliveryAddress, normalizeLocation } from '../src/delivery-address.js';
import { brazilDay, deliveryOnRoute, deliveryReady, deliveryStatuses, partnerAccount } from '../src/partner-program.js';

export const paidDelivery = order => order.channel === 'Delivery' && deliveryStatuses.includes(order.status)
  && (!order.onlinePayment || order.onlinePayment.state === 'paid');

export function courierCode(order, stage) {
  const secret = process.env.CREMOO_COURIER_CODE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw failure(503, 'A confirmação de entrega está indisponível.');
  const digest = createHmac('sha256', secret).update(JSON.stringify([
    'delivery-handoff-v1', order.id, order.created, order.customerId, order.onlinePayment?.id
  ])).digest();
  const pickup = digest.readUInt32BE(0) % 1_000_000;
  const offset = 1 + digest.readUInt32BE(4) % 999_999;
  return String(stage === 'pickup' ? pickup : (pickup + offset) % 1_000_000).padStart(6, '0');
}

export function courierSnapshot(state, courierId, now = new Date()) {
  if (!state.partners[courierId]?.courier?.active) return { active: false };
  const account = partnerAccount(state, courierId, now);
  const orders = state.orders.filter(order => paidDelivery(order) && order.courier?.userId === courierId && order.status !== 'Entregue')
    .map(order => {
      const route = [deliveryReady, deliveryOnRoute].includes(order.status);
      const address = route ? normalizeDeliveryAddress(order.deliveryAddress) : null;
      return { id: order.id, created: order.created, status: order.status,
        ...(route && {
          name: order.contact?.name ?? order.customerName ?? '',
          address: order.address,
          routeAddress: address ? [`${address.street}, ${address.number}`, address.district, address.city, address.state,
            address.postalCode, 'Brasil'].filter(Boolean).join(', ') : order.address,
          location: normalizeLocation(order.deliveryAddress?.location)
        }) };
    });
  return { active: true, today: brazilDay(now), orders, deliveries: account.deliveries,
    balance: account.deliveries.filter(item => !item.paidAt).reduce((total, item) => total + item.amount, 0) };
}

export function confirmCourierHandoff(state, courierId, { orderId, code, action }, now = new Date()) {
  if (!state.partners[courierId]?.courier?.active) throw failure(403, 'A função de entregador está desativada.');
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw failure(400, 'Informe o código de seis dígitos.');
  const order = state.orders.find(item => item.id === orderId && item.courier?.userId === courierId && paidDelivery(item));
  if (!order || order.customerId === courierId) throw failure(404, 'Pedido indisponível para este entregador.');
  const pickup = action === 'courier-pickup';
  const from = pickup ? deliveryReady : deliveryOnRoute;
  const to = pickup ? deliveryOnRoute : 'Entregue';
  if (order.status !== from && order.status !== to) throw failure(409, 'O pedido não está nessa etapa. Atualize a lista.');
  if (!timingSafeEqual(Buffer.from(code), Buffer.from(courierCode(order, pickup ? 'pickup' : 'delivery')))) {
    throw failure(422, pickup ? 'Código de coleta incorreto.' : 'Código de entrega incorreto.');
  }
  if (order.status === to) return {};
  const updated = { ...order, status: to, courier: { ...order.courier,
    ...(pickup ? { pickedUpAt: now.toISOString() } : { deliveredAt: now.toISOString() }) } };
  return { data: { ...state, orders: state.orders.map(item => item === order ? updated : item) } };
}
