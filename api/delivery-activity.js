import { failure } from '../server/cash-gateway.js';
import { cloudDatabase, identity, jsonHandler, requireStaff } from '../server/cloud-store.js';
import { limitAction } from '../server/request-limits.js';
import { onlineMethods } from '../src/delivery-payment.js';
import { dailyDeliveryActivity, deliveryVisitId, deliveryVisitLocation, detectDeliveryTraffic, markDeliveryTraffic } from '../server/delivery-activity.js';

export default jsonHandler(async req => {
  if (!['GET', 'POST'].includes(req.method)) throw failure(405, 'Método não permitido.');
  const db = cloudDatabase();
  if (req.method === 'GET') {
    const user = await identity(db, req);
    requireStaff(user);
    await limitAction(db, req, 'delivery-activity-read', { userId: user.id, limit: 90 });
    return dailyDeliveryActivity(db);
  }

  const { id, steps, presence } = req.body ?? {};
  if (Number(req.headers['content-length']) > 1024 || !deliveryVisitId(id)) throw failure(400, 'Evento de delivery inválido.');
  if (presence !== undefined) {
    if (steps !== undefined || !deliveryVisitId(presence?.connection) || typeof presence.visible !== 'boolean'
      || !Number.isSafeInteger(presence.sequence) || presence.sequence < 1 || presence.sequence > 2147483647) {
      throw failure(400, 'Presença do delivery inválida.');
    }
    await limitAction(db, req, 'delivery-presence', { userId: id, limit: 48, ipLimit: 240 });
    const traffic = presence.visible && presence.sequence === 1 && detectDeliveryTraffic(req.headers['user-agent']);
    if (traffic) await markDeliveryTraffic(db, id, traffic).catch(() => {});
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
      : !['opened', 'cart', 'checkout', 'interaction'].includes(stage) || value !== true)) throw failure(400, 'Evento de delivery inválido.');
  await limitAction(db, req, 'delivery-activity-write', { userId: id, limit: 36, ipLimit: 180 });
  const { interaction, ...funnelSteps } = steps;
  const traffic = detectDeliveryTraffic(req.headers['user-agent'], interaction);
  if (traffic) await markDeliveryTraffic(db, id, traffic).catch(() => {});
  const { error } = await db.rpc('cremoo_record_delivery_visit', { visit_id: id, steps: funnelSteps });
  if (error) throw failure(503, 'Não foi possível registrar a atividade do delivery.');
  return { recorded: true };
});
