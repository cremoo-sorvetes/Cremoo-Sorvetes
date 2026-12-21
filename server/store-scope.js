import { failure } from './cash-gateway.js';
import { coverageMessage, deliveryCityKey } from '../src/store-coverage.js';

export function storeForTerminal(state, terminalId) {
  return Object.values(state.stores ?? {}).find(store => store.terminals.includes(terminalId));
}

export function matchesStore(record, scopeId) {
  return (record.storeId ?? (record.channel === 'Delivery' ? null : record.terminalId)) === scopeId;
}

export function terminalScope(state, terminalId) {
  const store = storeForTerminal(state, terminalId);
  const id = store?.id ?? terminalId;
  return { id, store, shift: state.storeShifts?.[id] ?? null,
    orders: state.orders.filter(order => matchesStore(order, id)),
    shifts: state.shifts.filter(shift => matchesStore(shift, id)),
    cashOperations: state.cashOperations.filter(operation => matchesStore(operation, id)) };
}

export function publicAreas(state) {
  return Object.values(state.stores ?? {}).flatMap(store => store.cities.map(city => ({ ...city, open: store.deliveryOpen !== false })));
}

export function storeForAddress(state, address) {
  const key = deliveryCityKey(address);
  return key ? Object.values(state.stores ?? {}).find(store => store.cities.some(city => deliveryCityKey(city) === key)) : undefined;
}

export function resolveDeliveryStore(state, address) {
  if (state.settings.deliveryOpen === false) throw failure(409, 'O delivery está fechado. Sua sacola foi mantida.');
  const stores = Object.values(state.stores ?? {});
  if (!stores.length) return null;
  const key = deliveryCityKey(address);
  const store = storeForAddress(state, address);
  if (!key) throw failure(400, 'Informe a cidade e a UF do endereço de entrega.');
  if (!store) throw failure(409, coverageMessage.unserved);
  if (store.deliveryOpen === false) throw failure(409, coverageMessage.closed);
  return store;
}

export function orderInOperatorScope(state, user, order) {
  if (!user.terminal) return true;
  const store = storeForTerminal(state, user.terminal.id);
  return matchesStore(order, store?.id ?? user.terminal.id);
}
