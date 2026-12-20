import { createHmac, randomBytes } from 'node:crypto';
import { failure } from './cash-gateway.js';
import { readGateway, writeGateway } from './cloud-store.js';

const recordId = 'pos-login-key';
export const validTerminalToken = token => typeof token === 'string' && /^[0-9]{9}$/.test(token);

export function terminalLoginName(value) {
  if (typeof value !== 'string' || value.length > 100) return '';
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ');
}

export async function terminalLoginCredentials(db, value, token) {
  const name = terminalLoginName(value);
  if (!name || !validTerminalToken(token)) throw failure(400, 'Informe o nome e um token de 9 dígitos.');
  let key = (await readGateway(db, 'config', recordId))?.key;
  if (!key) {
    const generated = randomBytes(32).toString('hex');
    const inserted = await writeGateway(db, 'config', recordId, { key: generated }, true);
    key = inserted ? generated : (await readGateway(db, 'config', recordId))?.key;
  }
  if (!key) throw failure(503, 'O login do PDV está temporariamente indisponível.');
  const normalized = name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const digest = (...values) => createHmac('sha256', key).update(JSON.stringify(values)).digest('base64url');
  const loginId = digest('login', normalized).toLowerCase();
  return { name, loginId, email: `pdv-${loginId}@operadores.example.com`,
    password: 'Pdv1!' + digest('password', normalized, token) };
}
