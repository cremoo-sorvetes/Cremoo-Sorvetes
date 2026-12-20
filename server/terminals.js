import { createHash } from 'node:crypto';
import { failure } from './cash-gateway.js';

const terminalKey = /^([a-f0-9]{32})\.([a-f0-9]{64})$/;
export const terminalPrefix = 'pos-terminal-';
export const isOperator = user => user?.app_metadata?.cremoo_role === 'pos_operator';
export const canOperate = user => user?.app_metadata?.cremoo_role === 'admin' || isOperator(user);
export function requireOperator(user) {
  if (!canOperate(user)) throw failure(403, 'Esta operação é exclusiva da equipe da loja.');
}

export function terminalCredentials(req) {
  const key = typeof req.headers['x-mooberry-terminal'] === 'string' && req.headers['x-mooberry-terminal'].match(terminalKey);
  if (!key) throw failure(403, 'Entre pelo aplicativo MooBerry PDV para Windows.');
  return { id: terminalPrefix + key[1], hash: createHash('sha256').update(key[2]).digest('hex') };
}

export async function terminalRecord(db, id) {
  const { data, error } = await db.from('cremoo_gateway').select('data').eq('kind', 'config').eq('id', id).maybeSingle();
  if (error) throw failure(503, 'Não foi possível consultar o computador.');
  return data?.data;
}

export async function requireTerminal(db, req, user) {
  if (user.app_metadata.pos_enabled !== true) throw failure(403, 'Seu acesso ao PDV está suspenso.');
  if (user.app_metadata.pos_token !== true) throw failure(403, 'O administrador precisa definir o token do operador em Lojas.');
  const { id, hash } = terminalCredentials(req);
  const device = await terminalRecord(db, id);
  if (!device || device.hash !== hash || device.status !== 'active') {
    throw failure(403, 'O administrador precisa autorizar este computador em Lojas.');
  }
  return { id, label: device.label };
}
