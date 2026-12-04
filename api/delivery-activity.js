import { failure } from '../server/cash-gateway.js';
import { cloudDatabase, identity, jsonHandler, requireStaff } from '../server/cloud-store.js';
import { limitAction } from '../server/request-limits.js';
import { onlineMethods } from '../src/delivery-payment.js';
import { deliveryVisitId } from '../server/delivery-activity.js';

export default jsonHandler(async req => {
  if (!['GET', 'POST'].includes(req.method)) throw failure(405, 'Método não permitido.');
  const db = cloudDatabase();
  if (req.method === 'GET') {
    const user = await identity(db, req);
    requireStaff(user);
    await limitAction(db, req, 'delivery-activity-read', { userId: user.id, limit: 90 });
    const { data, error } = await db.rpc('cremoo_delivery_activity');
    if (error?.code === 'PGRST202') throw failure(503, 'Aplique a migração de atividade do delivery no Supabase para ativar este painel.');
    if (error) throw failure(503, 'Não foi possível consultar a atividade do delivery.');
    return data;
  }

  const { id, steps } = req.body ?? {};
  if (Number(req.headers['content-length']) > 1024 || !deliveryVisitId(id) || !steps || typeof steps !== 'object' || Array.isArray(steps)
    || Object.entries(steps).some(([stage, value]) => stage === 'method' ? typeof value !== 'string' || !Object.hasOwn(onlineMethods, value)
      : !['opened', 'cart', 'checkout'].includes(stage) || value !== true)) throw failure(400, 'Evento de delivery inválido.');
  await limitAction(db, req, 'delivery-activity-write', { userId: id, limit: 36, ipLimit: 180 });
  const { error } = await db.rpc('cremoo_record_delivery_visit', { visit_id: id, steps });
  if (error) throw failure(503, 'Não foi possível registrar a atividade do delivery.');
  return { recorded: true };
});
