import { asaas, failure } from '../server/cash-gateway.js';
import { changeShop, cloudDatabase, identity, jsonHandler, loadShop, readGateway, requireStaff, writeGateway } from '../server/cloud-store.js';
import { cashDate } from '../src/cash-closing.js';
import { stoneAccountId, stoneBank, stoneOperationKey } from '../server/stone-banking.js';
import { limitAction } from '../server/request-limits.js';

const publicConfig = config => config && { mode: config.mode, accountId: config.accountId, days: config.days, provider: 'Stone' };

export default jsonHandler(async req => {
  const db = cloudDatabase();
  const user = await identity(db, req);
  requireStaff(user);
  const action = req.query.action;
  const config = await readGateway(db, 'config', 'stone-banking');
  if (action === 'settings' && req.method === 'GET') return publicConfig(config);
  if (req.method !== 'POST') throw failure(405, 'Método não permitido.');
  await limitAction(db, req, 'cash-gateway', { userId: user.id, limit: 20 });
  if (action === 'settings') {
    const { mode, accountId, days } = req.body ?? {};
    const validity = Number(days);
    if (!['sandbox', 'production'].includes(mode) || typeof accountId !== 'string' || !stoneAccountId.test(accountId)
      || !Number.isInteger(validity) || validity < 1 || validity > 30) {
      throw failure(400, 'Confira o ambiente, o ID da conta Stone e a validade do boleto.');
    }
    const next = { mode, accountId: accountId.toLowerCase(), days: validity };
    const account = await stoneBank(next, '/accounts/' + next.accountId);
    if (account.id !== next.accountId) throw failure(409, 'A Stone não confirmou a conta selecionada.');
    await writeGateway(db, 'config', 'stone-banking', next);
    return publicConfig(next);
  }
  if (!['issue', 'pdf'].includes(action)) throw failure(404, 'Operação não encontrada.');
  const id = req.body?.id;
  const { data } = await loadShop(db);
  const shift = data.shifts.find(item => item.id === id);
  if (!(shift?.deposit > 0)) throw failure(409, 'O fechamento salvo não tem cédulas para depósito.');
  if (action === 'pdf') {
    const boleto = shift.boleto;
    if (boleto?.provider !== 'Stone' || !stoneAccountId.test(boleto.paymentId)) throw failure(404, 'Boleto Stone indisponível.');
    const bytes = await stoneBank(boleto, '/exports/barcode_payment_invoices/' + boleto.paymentId, { pdf: true });
    return { file: bytes.toString('base64') };
  }
  if (shift.boleto?.pdfUrl || shift.boleto?.provider === 'Stone') return shift.boleto;
  const reserved = await readGateway(db, 'deposit', id);
  if (reserved?.provider === 'Stone' || (!reserved && config)) {
    let attempt = reserved;
    if (!attempt) {
      const due = new Date(cashDate(Date.now()) + 'T12:00:00Z');
      due.setUTCDate(due.getUTCDate() + config.days);
      const next = { provider: 'Stone', mode: config.mode, accountId: config.accountId, amount: shift.deposit, dueDate: due.toISOString().slice(0, 10) };
      attempt = await writeGateway(db, 'deposit', id, next, true) ? next : await readGateway(db, 'deposit', id);
    }
    if (attempt?.provider !== 'Stone' || attempt.amount !== shift.deposit) {
      throw failure(409, 'O boleto já está em processamento ou o valor do fechamento mudou. Consulte novamente.');
    }
    const invoice = await stoneBank(attempt, '/barcode_payment_invoices', {
      operation: stoneOperationKey('deposit', id, attempt.mode, attempt.accountId),
      body: { account_id: attempt.accountId, amount: attempt.amount, expiration_date: attempt.dueDate,
        limit_date: attempt.dueDate, invoice_type: 'deposit', metadata: { cremoo_shift_id: id } }
    });
    if (!stoneAccountId.test(invoice.id) || invoice.amount !== attempt.amount || invoice.account_id !== attempt.accountId
      || invoice.invoice_type !== 'deposit' || invoice.expiration_date !== attempt.dueDate) {
      throw failure(502, 'A Stone ainda não confirmou o boleto para este fechamento.');
    }
    const boleto = { provider: 'Stone', value: attempt.amount / 100, mode: attempt.mode, paymentId: invoice.id, dueDate: attempt.dueDate };
    await changeShop(db, current => ({ data: { ...current, shifts: current.shifts.map(item => item.id === id ? { ...item, boleto } : item) } }));
    return boleto;
  }
  const legacyConfig = await readGateway(db, 'config', 'asaas');
  if (!legacyConfig?.key) throw failure(409, 'Configure o gateway Stone Banking para emitir o boleto.');
  const value = shift.deposit / 100;
  const externalReference = 'cremoo-caixa-' + id;
  return legacyDeposit(db, shift, value, externalReference, reserved, legacyConfig);
});

async function legacyDeposit(db, shift, value, externalReference, previous, config) {
  const { id } = shift;
  if (previous && (previous.mode !== config.mode || previous.payer !== config.payer || previous.value !== value)) {
    throw failure(409, 'Retorne à configuração original do gateway para consultar este boleto.');
  }
  const { data: payments, hasMore } = await asaas(config, '/payments?' + new URLSearchParams({ externalReference, limit: '2' }), null, fetch);
  if (!Array.isArray(payments) || payments.length > 1 || hasMore) throw failure(409, 'Confira a situação deste boleto no Asaas.');
  let payment = payments[0];
  const attempt = { mode: config.mode, payer: config.payer, value };
  if (!payment) {
    if (previous || !await writeGateway(db, 'deposit', id, attempt, true)) throw failure(409, 'A primeira solicitação ainda está em verificação no Asaas.');
    const due = new Date(cashDate(Date.now()) + 'T12:00:00Z');
    due.setUTCDate(due.getUTCDate() + config.days);
    try {
      payment = await asaas(config, '/payments', {
        customer: config.payer, billingType: 'BOLETO', value, dueDate: due.toISOString().slice(0, 10),
        externalReference, description: 'Cremoo · depósito do caixa ' + shift.businessDay
      }, fetch);
    } catch (error) {
      if (error.rejected) await db.from('cremoo_gateway').delete().eq('kind', 'deposit').eq('id', id);
      throw error;
    }
  }
  const url = URL.parse(payment.bankSlipUrl ?? '');
  if (payment.billingType !== 'BOLETO' || payment.customer !== config.payer || Number(payment.value) !== value
    || payment.externalReference !== externalReference || !payment.id || url?.protocol !== 'https:'
    || (url.hostname !== 'asaas.com' && !url.hostname.endsWith('.asaas.com'))) throw failure(409, 'O Asaas ainda não retornou o PDF deste boleto.');
  const boleto = { value, mode: config.mode, paymentId: payment.id, pdfUrl: url.href, dueDate: payment.dueDate };
  await changeShop(db, current => ({ data: { ...current, shifts: current.shifts.map(item => item.id === id ? { ...item, boleto } : item) } }));
  return boleto;
}
