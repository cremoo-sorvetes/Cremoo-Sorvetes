import { changeShop, customerCodes, customerProfile } from './cloud-store.js';
import { canOperate } from './terminals.js';
import { failure } from './cash-gateway.js';
import { addonFiscalReady, fiscalConfig, scheduleFiscalOrder } from './fiscal.js';
import { posCartLines, registerOrder, subtotal } from '../src/store.js';
import { paidAddonProducts } from '../src/paid-addons.js';
import { fiscalCpf } from '../src/fiscal-fields.js';
import { cashDate, reconcileCash } from '../src/cash-closing.js';
import { pointInProgress, pointMethods } from '../src/point-methods.js';
import { registerExchange, registerWithdrawal } from '../src/pos-operations.js';

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const validMoney = amount => Number.isSafeInteger(amount) && amount >= 0 && amount <= 9_999_999_999;
const actor = user => ({ operator: user.user_metadata.name, operatorId: user.id, terminalId: user.terminal.id });

export async function terminalSale(db, user, body) {
  const cart = body.cart;
  if (!uuid.test(body.id ?? '') || !cart || typeof cart !== 'object' || Array.isArray(cart)
    || !Object.keys(cart).length || Object.keys(cart).length > 60 || Object.entries(cart).some(
      ([key, qty]) => key.length > 2048 || !Number.isSafeInteger(qty) || qty < 1 || qty > 100)
    || !validMoney(body.discount) || Object.hasOwn(pointMethods, body.method ?? '')) throw failure(400, 'Confira os dados da venda.');
  const fiscal = await fiscalConfig(db);
  const cpf = fiscalCpf(body.fiscalCpf);
  const customers = [];
  if (body.customerId != null) {
    if (!uuid.test(body.customerId)) throw failure(400, 'Cliente inválido.');
    const [{ data }, codes] = await Promise.all([db.auth.admin.getUserById(body.customerId), customerCodes(db, [body.customerId])]);
    if (!data?.user || data.user.is_anonymous || canOperate(data.user)) throw failure(400, 'Cliente indisponível.');
    customers.push(customerProfile(data.user, codes.get(body.customerId)));
  }
  const result = await changeShop(db, current => {
    const prior = current.orders.find(item => item.terminalSaleId === body.id);
    if (prior) {
      if (prior.terminalId !== user.terminal.id) throw failure(409, 'Identificador de venda indisponível.');
      return { order: prior };
    }
    if (current.shift?.id !== body.shiftId) throw failure(409, 'O caixa mudou. Confira antes de concluir a venda.');
    const posFiscalAddonIds = fiscal?.enabled && fiscal.pdv
      ? paidAddonProducts(current).filter(item => addonFiscalReady(fiscal, item.id)).map(item => item.id) : undefined;
    let items;
    try { items = posCartLines({ ...current, posFiscalAddonIds }, cart); }
    catch { throw failure(400, 'Confira as opções dos produtos.'); }
    const total = subtotal(items) - body.discount;
    if (items.length !== Object.keys(cart).length || !validMoney(total) || body.expectedTotal !== total) {
      throw failure(409, 'Confira o total atualizado antes de receber o pagamento.');
    }
    if (fiscal?.enabled && fiscal.pdv && total >= 1000000 && !cpf) throw failure(400, 'Informe o CPF do consumidor.');
    const registered = registerOrder({ ...current, customers }, { channel: 'PDV', items, method: body.method, payments: body.payments,
      discount: body.discount, customerId: body.customerId, fiscalCpf: cpf });
    if (registered.error) throw failure(409, registered.error);
    Object.assign(registered.order, actor(user), { terminalSaleId: body.id });
    return registered;
  });
  if (result.data) scheduleFiscalOrder(db, result.order.id);
  return { order: result.order };
}

export async function terminalOperation(db, user, body) {
  const result = await changeShop(db, current => {
    const now = new Date();
    if (body.operation === 'open') {
      if (current.shift || !validMoney(body.opening)) throw failure(409, 'Confira o fundo e o estado do caixa.');
      return { data: { ...current, shift: { ...actor(user), id: crypto.randomUUID(), opening: body.opening, created: now.toISOString() } } };
    }
    if (!current.shift || current.shift.id !== body.shiftId) throw failure(409, 'O caixa mudou. Atualize e tente novamente.');
    if (body.operation === 'close') {
      if (current.orders.some(pointInProgress)) throw failure(409, 'Concilie a cobrança da Point antes de fechar o caixa.');
      const review = reconcileCash(current, { notes: body.notes, coins: body.coins });
      if (!review || !validMoney(body.notes) || !validMoney(body.coins) || JSON.stringify(review) !== JSON.stringify(body.review)) {
        throw failure(409, 'O caixa mudou após a conferência. Revise a contagem.');
      }
      const record = { ...current.shift, ...review, closed: now.toISOString(), businessDay: cashDate(now),
        note: typeof body.note === 'string' ? body.note.trim().slice(0, 400) : '', closedBy: actor(user) };
      return { data: { ...current, shift: null, shifts: [record, ...current.shifts] }, record };
    }
    if (!uuid.test(body.id ?? '')) throw failure(400, 'Identificador da operação inválido.');
    const previous = current.cashOperations.find(item => item.id === body.id);
    if (previous) {
      if (previous.terminalId !== user.terminal.id || previous.operatorId !== user.id || previous.type !== body.operation) {
        throw failure(409, 'Identificador da operação indisponível.');
      }
      return { operation: previous };
    }
    let change;
    if (body.operation === 'withdrawal' && typeof body.reason === 'string' && body.reason.length <= 180) change = registerWithdrawal(current, body, now);
    if (body.operation === 'exchange' && typeof body.replacementKey === 'string' && body.replacementKey.length <= 2048 && typeof body.restock === 'boolean') {
      change = registerExchange(current, body, now);
    }
    if (!change) throw failure(400, 'Operação inválida.');
    if (change.error) throw failure(409, change.error);
    Object.assign(change.operation, actor(user), { id: body.id });
    return change;
  });
  return { record: result.record, operation: result.operation };
}
