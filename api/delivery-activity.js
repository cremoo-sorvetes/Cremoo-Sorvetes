import { failure } from '../server/cash-gateway.js';
import { cloudDatabase, identity, jsonHandler, requireStaff } from '../server/cloud-store.js';
import { limitAction } from '../server/request-limits.js';
import { onlineMethods } from '../src/delivery-payment.js';
import { deliveryVisitId, deliveryVisitLocation } from '../server/delivery-activity.js';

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

  const { id, steps, presence } = req.body ?? {};
  if (Number(req.headers['content-length']) > 1024 || !deliveryVisitId(id)) throw failure(400, 'Evento de delivery inválido.');
  if (presence !== undefined) {
    if (steps !== undefined || !deliveryVisitId(presence?.connection) || typeof presence.visible !== 'boolean'
      || !Number.isSafeInteger(presence.sequence) || presence.sequence < 1 || presence.sequence > 2147483647) {
      throw failure(400, 'Presença do delivery inválida.');
    }
    await limitAction(db, req, 'delivery-presence', { userId: id, limit: 48, ipLimit: 240 });
    const location = presence.visible && deliveryVisitLocation(req.headers);
    const { error } = await db.rpc(location ? 'cremoo_record_delivery_presence_with_location' : 'cremoo_record_delivery_presence', {
      ...location,
      visit_id: id, connection_id: presence.connection, event_sequence: presence.sequence, visible: presence.visible
    });
    if (error) throw failure(503, 'Não foi possível registrar a presença do delivery.');
    return { recorded: true };
  }
  if (!steps || typeof steps !== 'object' || Array.isArray(steps)
    || Object.entries(steps).some(([stage, value]) => stage === 'method' ? typeof value !== 'string' || !Object.hasOwn(onlineMethods, value)
      : !['opened', 'cart', 'checkout'].includes(stage) || value !== true)) throw failure(400, 'Evento de delivery inválido.');
  await limitAction(db, req, 'delivery-activity-write', { userId: id, limit: 36, ipLimit: 180 });
  const { error } = await db.rpc('cremoo_record_delivery_visit', { visit_id: id, steps });
  if (error) throw failure(503, 'Não foi possível registrar a atividade do delivery.');
  return { recorded: true };
});
