import { cloudDatabase, identity, jsonHandler, requireStaff } from '../server/cloud-store.js';
import { failure } from '../server/cash-gateway.js';

export default jsonHandler(async req => {
  if (req.method !== 'GET') throw failure(405, 'Método não permitido.');
  const db = cloudDatabase();
  requireStaff(await identity(db, req));
  const id = req.query.id;
  if (typeof id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) {
    throw failure(400, 'Cliente inválido.');
  }
  const { data, error } = await db.storage.from('cremoo-avatars').createSignedUrl(`${id}/avatar.jpg`, 120);
  if (error || !data?.signedUrl) return { url: null };
  return { url: data.signedUrl };
});
