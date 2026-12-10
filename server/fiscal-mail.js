import { randomUUID } from 'node:crypto';
import { loadShop, readGateway } from './cloud-store.js';
import { nativeFiscal } from './native-fiscal.js';
import { failure } from './cash-gateway.js';
import { notifyFiscalDocument } from './shop-signals.js';

const mailTable = db => db.from('cremoo_fiscal_receipt_emails');
const publicColumns = 'status,sent_at,message';

export async function fiscalReceiptEmailStatus(db, orderId) {
  const { data, error } = await mailTable(db).select(publicColumns).eq('order_id', orderId).maybeSingle();
  if (error?.code === 'PGRST205') return null;
  if (error) throw failure(503, 'Não foi possível consultar o envio da nota.');
  return data;
}

export async function fiscalReceiptEmail(db, orderId, { immediate = false, invoice, order, fetcher = fetch } = {}) {
  const id = String(orderId);
  if (!/^\d{1,16}$/.test(id)) throw failure(400, 'Pedido inválido.');
  const now = new Date().toISOString();
  const lease = randomUUID();
  let claim = mailTable(db).update({ lease_id: lease, lease_until: new Date(Date.now() + 60_000).toISOString() })
    .eq('order_id', id).in('status', ['pending', 'retry']).lte('lease_until', now);
  if (!immediate) claim = claim.lte('next_attempt_at', now);
  const { data: job, error: claimError } = await claim.select('submitted_at,payload').maybeSingle();
  if (claimError) throw failure(503, 'Não foi possível reservar o envio da nota.');
  if (!job) return fiscalReceiptEmailStatus(db, id);

  let outcome;
  try {
    if (!invoice) {
      const result = await db.from('cremoo_fiscal_payments').select('status,environment,channel,document').eq('order_id', id).maybeSingle();
      if (result.error) throw failure(503, 'Não foi possível consultar a nota fiscal.');
      invoice = result.data;
    }
    if (invoice?.status !== 'authorized' || invoice.environment !== 'production' || invoice.channel !== 'Delivery'
      || !/^\d{44}$/.test(invoice.document?.key)) throw failure(409, 'A nota fiscal de produção precisa estar autorizada.');
    order ??= (await loadShop(db)).data.orders.find(item => String(item.id) === id);
    if (order?.channel !== 'Delivery' || order.onlinePayment?.state !== 'paid' || order.onlinePayment.mode !== 'production' || !order.customerId) {
      throw failure(409, 'O pedido precisa ter pagamento confirmado e cliente identificado.');
    }
    const resend = await readGateway(db, 'config', 'resend');
    if (!resend?.key || !resend.sender || !resend.name) throw failure(503, 'Configure a Resend em Marketing para enviar a nota.');
    const customer = await db.auth.admin.getUserById(order.customerId);
    if (customer.error && customer.error.status !== 404) throw failure(503, 'Não foi possível consultar o e-mail do cliente.');
    const user = customer.data?.user;
    if (!user?.email_confirmed_at || !user.email) throw failure(503, 'O cliente precisa ter um e-mail confirmado.');
    if (job.submitted_at && Date.now() - Date.parse(job.submitted_at) >= 23 * 3600_000) {
      throw failure(409, 'Confira na Resend se o envio anterior foi recebido antes de reenviar.');
    }
    const content = job.payload ?? { from: `${resend.name} <${resend.sender}>`, to: [user.email], subject: `MooBerry · Nota fiscal do pedido #${id}` };
    if (job.payload && job.payload.to[0] !== user.email) throw failure(409, 'O e-mail da conta mudou após a primeira tentativa. Confira o envio anterior.');
    const introduction = `A nota fiscal do seu pedido #${id} na MooBerry foi autorizada.`;
    if (!job.payload && invoice.document.provider === 'native') {
      const pdf = await nativeFiscal(`/documents/CREMOONFCE${id}/pdf80`, undefined, { mode: 'production', binary: true, fetcher });
      const file = Buffer.from(await pdf.arrayBuffer());
      if (file.length > 4_000_000 || file.subarray(0, 5).toString() !== '%PDF-') throw failure(503, 'O PDF da nota ainda está indisponível.');
      content.text = `${introduction}\n\nA notinha em PDF está anexada.\n\nChave de acesso: ${invoice.document.key}`;
      content.attachments = [{ filename: `mooberry-nota-${id}.pdf`, content: file.toString('base64') }];
    } else if (!job.payload) {
      const official = URL.parse(invoice.document.danfe ?? '');
      if (official?.origin !== 'https://api.focusnfe.com.br' || official.username || official.password) {
        throw failure(503, 'O link oficial do DANFE ainda está indisponível.');
      }
      content.text = `${introduction}\n\nAbra a notinha: ${official.href}\n\nChave de acesso: ${invoice.document.key}`;
    }
    // Record the first request before sending so an uncertain response is retried only within the provider's idempotency window.
    if (!job.submitted_at) {
      const { data: marked, error } = await mailTable(db).update({ submitted_at: now, payload: content }).eq('lease_id', lease).eq('order_id', id).select('order_id').maybeSingle();
      if (error || !marked) throw failure(503, 'Não foi possível preparar o registro do envio.');
    }
    const response = await fetcher('https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${resend.key}`, 'Content-Type': 'application/json', 'Idempotency-Key': `cremoo-nfce-${invoice.document.key}` },
      body: JSON.stringify(content)
    });
    const result = await response.json().catch(() => null);
    if (response.status === 409 && result?.name === 'invalid_idempotent_request') throw failure(409, 'Confira o envio anterior no painel da Resend.');
    if (!response.ok || typeof result?.id !== 'string') {
      const error = failure(503, `A Resend não confirmou o envio (HTTP ${response.status}).`);
      error.clearPayload = !job.submitted_at && [400, 401, 403, 422, 429].includes(response.status);
      throw error;
    }
    outcome = { status: 'sent', sent_at: new Date().toISOString(), provider_id: result.id, message: null, payload: null };
  } catch (error) {
    outcome = { status: error.status === 409 ? 'review' : 'retry', next_attempt_at: new Date(Date.now() + 60_000).toISOString(),
      message: error.status ? error.message : 'A entrega do e-mail não foi confirmada.',
      ...(error.clearPayload && { submitted_at: null, payload: null }), ...(error.status === 409 && { payload: null }) };
  }
  const { data, error } = await mailTable(db).update({ ...outcome, lease_id: null, lease_until: '-infinity' })
    .eq('order_id', id).eq('lease_id', lease).select(publicColumns).maybeSingle();
  if (error) throw failure(503, 'Não foi possível registrar a resposta do envio.');
  if (data) await notifyFiscalDocument(db, order);
  return data;
}

export async function retryFiscalReceiptEmails(db) {
  const now = new Date().toISOString();
  const { data, error } = await mailTable(db).select('order_id').in('status', ['pending', 'retry'])
    .lte('next_attempt_at', now).lte('lease_until', now).order('next_attempt_at').limit(10);
  if (error) throw failure(503, 'A fila de e-mails fiscais está indisponível.');
  await Promise.allSettled(data.map(row => fiscalReceiptEmail(db, row.order_id)));
}
