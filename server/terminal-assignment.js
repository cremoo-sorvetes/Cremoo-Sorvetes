import { changeShop } from './cloud-store.js';
import { failure } from './cash-gateway.js';
import { operatorTerminalScope, storeForOperator } from './store-scope.js';
import { terminalRecord } from './terminals.js';
import { pointInProgress } from '../src/point-methods.js';

export function bindOperatorTerminal(db, user, terminal) {
  return changeShop(db, async current => {
    const scope = operatorTerminalScope(current, { ...user, terminal });
    const store = storeForOperator(current, user);
    if (!store || scope.store || scope.shift || scope.orders.some(pointInProgress)) return {};
    const device = await terminalRecord(db, terminal.id);
    if (!['active', 'pending'].includes(device?.status)) throw failure(409, 'Confira a autorização deste computador em Lojas.');
    if (store.terminals.length >= 100) throw failure(409, 'A loja atingiu o limite de computadores cadastrados.');
    return { data: { ...current, stores: {
      ...current.stores, [store.id]: { ...store, terminals: [...store.terminals, terminal.id] }
    } } };
  });
}
