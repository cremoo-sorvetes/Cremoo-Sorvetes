import { failure } from '../server/cash-gateway.js';
import { cloudDatabase, identity, jsonHandler, loadShop } from '../server/cloud-store.js';
import { requireOperator } from '../server/terminals.js';
import { operatorTerminalScope } from '../server/store-scope.js';
import { stoneAccountId, stoneBank } from '../server/stone-banking.js';
import { limitAction } from '../server/request-limits.js';

export default jsonHandler(async req => {
  const db = cloudDatabase();
  const user = await identity(db, req);
  requireOperator(user);
  if (req.method !== 'POST' || req.query.action !== 'pdf') throw failure(404, 'Operação não encontrada.');
  const { data } = await loadShop(db);
  const shifts = user.terminal ? operatorTerminalScope(data, user).shifts : data.shifts;
  const boleto = shifts.find(item => item.id === req.body?.id)?.boleto;
  if (boleto?.provider !== 'Stone' || !stoneAccountId.test(boleto.paymentId)) throw failure(404, 'Boleto histórico indisponível.');
  await limitAction(db, req, 'cash-gateway', { userId: user.id, limit: 20 });
  const bytes = await stoneBank(boleto, '/exports/barcode_payment_invoices/' + boleto.paymentId, { pdf: true });
  return { file: bytes.toString('base64') };
});
