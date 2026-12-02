import { asaas, failure } from '../server/cash-gateway.js';
import { changeShop, cloudDatabase, identity, jsonHandler, loadShop, readGateway, requireStaff, writeGateway } from '../server/cloud-store.js';
import { cashDate } from '../src/cash-closing.js';

const publicConfig = config => config ? { mode: config.mode, payer: config.payer, days: config.days, provider: 'Asaas' } : null;

export default jsonHandler(async req => {
  const db = cloudDatabase();
  requireStaff(await identity(db, req));
  const action = req.query.action;
  const config = await readGateway(db, 'config', 'asaas');
  if (action === 'settings' && req.method === 'GET') return publicConfig(config);
  if (req.method !== 'POST') throw failure(405, 'Método não permitido.');
  if (action === 'settings') {
    const { mode, payer, days, key } = req.body ?? {};
    const validity = Number(days);
    const secret = (typeof key === 'string' && key.trim()) || (config?.mode === mode && config.key);
    if (!['sandbox', 'production'].includes(mode) || !/^cus_[a-zA-Z0-9]+$/.test(payer)
      || !Number.isInteger(validity) || validity < 1 || validity > 30 || !secret || secret.length > 512) {
      throw failure(400, 'Confira o ambiente, a chave de API, o pagador e a validade do boleto.');
    }
    const next = { mode, payer, days: validity, key: secret };
    await asaas(next, '/customers/' + payer, null, fetch);
    await writeGateway(db, 'config', 'asaas', next);
    return publicConfig(next);
  }
  if (action !== 'issue') throw failure(404, 'Operação não encontrada.');
  const id = req.body?.id;
  const { data } = await loadShop(db);
  const shift = data.shifts.find(item => item.id === id);
  if (!(shift?.deposit > 0)) throw failure(409, 'O fechamento salvo não tem cédulas para depósito.');
  if (shift.boleto?.pdfUrl) return shift.boleto;
  if (!config?.key) throw failure(409, 'Configure o gateway Asaas para emitir o boleto.');
  const value = shift.deposit / 100;
  const externalReference = 'cremoo-caixa-' + id;
  const previous = await readGateway(db, 'deposit', id);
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
});
