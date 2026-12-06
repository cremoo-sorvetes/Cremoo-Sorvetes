import { timingSafeEqual } from 'node:crypto';
import { failure } from '../server/cash-gateway.js';
import { cloudDatabase, jsonHandler } from '../server/cloud-store.js';
import { retryFiscalQueue } from '../server/fiscal.js';
import { retryFiscalReceiptEmails } from '../server/fiscal-mail.js';
import { runCampaigns } from '../server/campaign-delivery.js';
import { cleanRequestLimits } from '../server/request-limits.js';
import { cleanDeliveryTraffic } from '../server/delivery-activity.js';

export default jsonHandler(async req => {
  if (req.method !== 'GET') throw failure(405, 'Método não permitido.');
  if (!process.env.CRON_SECRET) throw failure(503, 'Agendamento ainda não configurado.');
  const expected = Buffer.from('Bearer ' + process.env.CRON_SECRET);
  const received = Buffer.from(req.headers.authorization ?? '');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    throw failure(401, 'Agendamento não autorizado.');
  }

  const db = cloudDatabase();
  const { error } = await db.from('cremoo_shop').select('id').eq('id', 1)
    .abortSignal(AbortSignal.timeout(10000)).single();
  if (error) throw failure(503, 'Supabase indisponível.');
  const expiredPresence = db.from('cremoo_delivery_presence').delete()
    .lt('expires_at', new Date(Date.now() - 86400_000).toISOString());
  const [fiscal, marketing, receipts] = await Promise.allSettled([retryFiscalQueue(db), runCampaigns(db), retryFiscalReceiptEmails(db), cleanRequestLimits(db), expiredPresence, cleanDeliveryTraffic(db)]);
  if (fiscal.status === 'rejected') throw fiscal.reason;
  if (marketing.status === 'rejected') throw marketing.reason;
  if (receipts.status === 'rejected') throw receipts.reason;
  return { ok: true, marketing: marketing.value };
});
