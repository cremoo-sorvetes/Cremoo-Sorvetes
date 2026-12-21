import { failure } from './cash-gateway.js';
import { coverageMessage, deliveryCityKey } from '../src/store-coverage.js';

export function storeForTerminal(state, terminalId) {
  return Object.values(state.stores ?? {}).find(store => store.terminals.includes(terminalId));
}

function storeNameKey(name) {
  return typeof name === 'string' ? name.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase() : '';
}

export function storeForOperator(state, user) {
  const id = user.app_metadata?.pos_store_id;
  if (id) return Object.hasOwn(state.stores ?? {}, id) ? state.stores[id] : undefined;
  const name = storeNameKey(user.user_metadata?.name);
  const matches = name ? Object.values(state.stores ?? {}).filter(store => storeNameKey(store.name) === name) : [];
  return matches.length === 1 ? matches[0] : undefined;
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

export function operatorTerminalScope(state, user) {
  const scope = terminalScope(state, user.terminal.id);
  const assigned = storeForOperator(state, user);
  if (scope.store && (assigned && assigned.id !== scope.id || user.app_metadata?.pos_store_id && !assigned)) {
    throw failure(409, 'Este computador pertence a outra loja. Use o login da unidade vinculada.');
  }
  return scope;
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
  return matchesStore(order, operatorTerminalScope(state, user).id);
}
