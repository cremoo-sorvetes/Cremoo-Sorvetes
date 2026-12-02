import { cartKeyFor, cartLines, methods, orderPayments, subtotal } from './store.js';
import { receiveUnits } from './inventory-cost.js';

export function cashBalance(data) {
  if (!data.shift) return { expected: 0, withdrawn: 0, payments: new Map(), operations: [] };
  const operations = data.cashOperations.filter(item => item.shiftId === data.shift.id);
  const payments = new Map();
  const sales = new Map();
  const exchanges = new Map();
  for (const order of data.orders) {
    if (order.channel !== 'PDV' || order.status !== 'Concluído' || order.shiftId !== data.shift.id) continue;
    for (const { method, amount } of orderPayments(order)) {
      sales.set(method, (sales.get(method) ?? 0) + amount);
      payments.set(method, sales.get(method));
    }
  }
  let withdrawn = 0;
  for (const operation of operations) {
    if (operation.type === 'withdrawal') withdrawn += operation.amount;
    else if (operation.type === 'exchange' && operation.method) {
      exchanges.set(operation.method, (exchanges.get(operation.method) ?? 0) + operation.amount);
      payments.set(operation.method, (sales.get(operation.method) ?? 0) + exchanges.get(operation.method));
    }
  }
  return { expected: data.shift.opening + (payments.get('Dinheiro') ?? 0) - withdrawn, withdrawn, sales, exchanges, payments, operations };
}

export function registerWithdrawal(data, { amount, reason }, now = new Date()) {
  if (!data.shift) return { error: 'Abra o caixa antes de registrar a sangria.' };
  if (!Number.isSafeInteger(amount) || amount <= 0 || !reason.trim()) return { error: 'Informe um valor válido e o motivo da retirada.' };
  if (amount > cashBalance(data).expected) return { error: 'O valor excede o dinheiro disponível no caixa.' };
  const operation = {
    id: crypto.randomUUID(), type: 'withdrawal', shiftId: data.shift.id, operator: data.shift.operator,
    amount, reason: reason.trim(), created: now.toISOString()
  };
  return { operation, data: { ...data, cashOperations: [operation, ...data.cashOperations] } };
}

export function exchangeableLines(data, order) {
  const exchanged = new Map();
  for (const operation of data.cashOperations) {
    if (operation.type !== 'exchange' || operation.orderId !== order.id) continue;
    exchanged.set(operation.lineIndex, (exchanged.get(operation.lineIndex) ?? 0) + 1);
  }
  const gross = subtotal(order.items);
  let previousValue = 0;
  return order.items.map((item, index) => {
    const used = exchanged.get(index) ?? 0;
    const position = previousValue + used * item.price;
    previousValue += item.qty * item.price;
    // Rateia o desconto original por unidade, incluindo o arredondamento de centavos.
    const credit = gross ? Math.round((position + item.price) * order.total / gross) - Math.round(position * order.total / gross) : 0;
    return { item, index, remaining: Math.max(0, item.qty - used), credit };
  });
}

export function registerExchange(data, { orderId, lineIndex, replacementKey, method, restock = false }, now = new Date()) {
  if (!data.shift) return { error: 'Abra o caixa antes de registrar a troca.' };
  const order = data.orders.find(item => item.id === orderId && item.channel === 'PDV' && item.status === 'Concluído');
  if (!order) return { error: 'Cupom do PDV não encontrado.' };
  const line = exchangeableLines(data, order).find(item => item.index === lineIndex);
  if (!line?.remaining) return { error: 'Esta unidade já foi trocada.' };
  const [replacement] = cartLines(data.products, { [replacementKey]: 1 }, data.addons);
  if (!replacement?.active || !replacement.valid || replacement.stock < 1) return { error: 'O produto escolhido está indisponível.' };
  const originalKey = line.item.key ?? cartKeyFor(line.item.id, line.item.sizeId, line.item.addonIds);
  if (replacementKey === originalKey) return { error: 'Escolha outro produto ou uma configuração diferente para a troca.' };
  const amount = replacement.price - line.credit;
  if (amount > 0 && !methods.includes(method)) return { error: 'Informe a forma de pagamento da diferença.' };
  if (amount < 0 && -amount > cashBalance(data).expected) return { error: 'O dinheiro disponível no caixa é insuficiente para o troco.' };
  const created = now.toISOString();
  const returned = restock && data.products.some(product => product.id === line.item.id);
  const operation = {
    id: crypto.randomUUID(), type: 'exchange', shiftId: data.shift.id, operator: data.shift.operator,
    created, orderId, lineIndex, amount, method: amount < 0 ? 'Dinheiro' : amount > 0 ? method : null,
    returned, credit: line.credit, original: line.item,
    replacement: { id: replacement.id, name: replacement.name, price: replacement.price, choices: replacement.choices }
  };
  const products = data.products.map(product => {
    const remaining = product.id === replacement.id ? { ...product, stock: product.stock - 1 } : product;
    return returned && product.id === line.item.id ? receiveUnits(remaining, 1, line.item.unitCost) : remaining;
  });
  const movements = [{ id: crypto.randomUUID(), product: replacement.name, qty: -1, note: `Troca · cupom #${orderId}`, created }];
  if (returned) movements.push({ id: crypto.randomUUID(), product: line.item.name, qty: 1, note: `Retorno de troca · cupom #${orderId}`, created });
  return { operation, data: { ...data, products, cashOperations: [operation, ...data.cashOperations], movements: [...movements, ...data.movements] } };
}
