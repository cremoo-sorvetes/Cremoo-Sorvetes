import { cashBalance } from './pos-operations.js';
import { externalMethods, methods } from './store.js';
import { pointMethods } from './point-methods.js';

export const cashPaymentMethods = payments => [...new Set([...methods,
  ...[...Object.keys(pointMethods), ...externalMethods].filter(method => payments.has(method))])];

const businessDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
export const cashDate = value => businessDate.format(new Date(value));
export const cashMonth = value => cashDate(value).slice(0, 7);

export function parseCash(value) {
  const parts = String(value).trim().match(/^(\d{1,8})(?:[,.](\d{1,2}))?$/);
  return parts ? Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0')) : null;
}

export function reconcileCash(data, entries) {
  if (!data.shift) return null;
  const { sales, exchanges, payments, expected, withdrawn } = cashBalance(data);
  const { notes, coins } = entries;
  if (![notes, coins].every(value => Number.isSafeInteger(value) && value >= 0)) return null;
  const counted = notes + coins;
  const rows = cashPaymentMethods(payments).map(method => {
    const cash = method === 'Dinheiro';
    return {
      method, sales: sales.get(method) ?? 0, exchanges: exchanges.get(method) ?? 0,
      recorded: cash ? expected : payments.get(method) ?? 0,
      reported: cash ? counted : null,
      balance: cash ? counted - expected : 0
    };
  });
  return { expected, counted, notes, coins, withdrawn, rows, deposit: Math.max(0, notes - data.shift.opening) };
}

export function summarizeCashMonth(shifts, month) {
  const days = new Map();
  const totals = { over: 0, short: 0, net: 0, cashOver: 0, cashShort: 0, cashNet: 0, deposit: 0, count: 0 };
  for (const shift of shifts) {
    const day = shift.businessDay ?? cashDate(shift.closed);
    if (day.slice(0, 7) !== month) continue;
    const entry = days.get(day) ?? { day, over: 0, short: 0, net: 0, cashOver: 0, cashShort: 0, cashNet: 0, deposit: 0, count: 0 };
    const rows = shift.rows ?? [{ method: 'Dinheiro', balance: shift.counted - shift.expected }];
    for (const row of rows) {
      entry.over += Math.max(0, row.balance);
      entry.short += Math.max(0, -row.balance);
      if (row.method === 'Dinheiro') {
        entry.cashOver += Math.max(0, row.balance);
        entry.cashShort += Math.max(0, -row.balance);
      }
    }
    entry.deposit += shift.deposit ?? 0;
    entry.count++;
    days.set(day, entry);
  }
  const sorted = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
  for (const entry of sorted) {
    entry.net = entry.over - entry.short;
    entry.cashNet = entry.cashOver - entry.cashShort;
    for (const key of Object.keys(totals)) totals[key] += entry[key];
    entry.accumulated = totals.net;
    entry.cashAccumulated = totals.cashNet;
  }
  return { days: sorted, totals };
}
