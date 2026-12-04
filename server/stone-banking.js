import { createHash, randomUUID, sign } from 'node:crypto';
import { failure } from './cash-gateway.js';

export const stoneAccountId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const cached = new Map();
export const stoneOperationKey = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

function credentials(mode, env) {
  if (!['sandbox', 'production'].includes(mode)) throw failure(422, 'Selecione um ambiente Stone Banking.');
  const prefix = 'CREMOO_STONE_BANKING_' + mode.toUpperCase();
  const clientId = env[prefix + '_CLIENT_ID'];
  const key = env[prefix + '_PRIVATE_KEY']?.replace(/\\n/g, '\n');
  if (!clientId || !key) throw failure(503, 'Configure o Client ID e a chave privada Stone Banking na Vercel.');
  const subdomain = mode === 'sandbox' ? 'sandbox-' : '';
  return { clientId, key, issuer: 'https://' + subdomain + 'accounts.openbank.stone.com.br/auth/realms/stone_bank',
    origin: 'https://' + subdomain + 'api.openbank.stone.com.br' };
}

async function accessToken(mode, fetcher, env) {
  const { clientId, key, issuer, origin } = credentials(mode, env);
  const cacheKey = stoneOperationKey(issuer, clientId, key);
  const previous = cached.get(cacheKey);
  if (previous?.expires > Date.now()) return { origin, token: previous.token };
  const iat = Math.floor(Date.now() / 1000);
  const unsigned = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({
    aud: issuer, realm: 'stone_bank', sub: clientId, clientId, iss: clientId, jti: randomUUID(), iat, exp: iat + 60
  });
  let signature;
  try { signature = sign('RSA-SHA256', Buffer.from(unsigned), key).toString('base64url'); }
  catch { throw failure(422, 'Confira a chave privada RSA da Stone Banking.'); }
  const response = await fetcher(issuer + '/protocol/openid-connect/token', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(6500),
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'CREMOO Banking/1.0' },
    body: new URLSearchParams({ client_id: clientId, grant_type: 'client_credentials',
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer', client_assertion: unsigned + '.' + signature })
  }).catch(() => { throw failure(503, 'A autenticação Stone Banking está indisponível.'); });
  const result = await response.json().catch(() => null);
  if (!response.ok || typeof result?.access_token !== 'string') throw failure(503, 'A Stone Banking não autorizou a aplicação.');
  const lifetime = Math.max(0, Math.min(Number(result.expires_in) || 0, 900) - 30);
  cached.set(cacheKey, { token: result.access_token, expires: Date.now() + lifetime * 1000 });
  return { origin, token: result.access_token };
}

export async function stoneBank(config, path, { body, operation, pdf, fetcher = fetch, env = process.env } = {}) {
  const { origin, token } = await accessToken(config.mode, fetcher, env);
  const response = await fetcher(origin + '/api/v1' + path, {
    method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(7000),
    headers: { authorization: 'Bearer ' + token, 'user-agent': 'CREMOO Banking/1.0',
      accept: pdf ? 'application/pdf' : 'application/json',
      ...(operation && { 'x-stone-idempotency-key': operation }),
      ...(body !== undefined && { 'content-type': 'application/json' }) },
    ...(body !== undefined && { body: JSON.stringify(body) })
  }).catch(() => { throw failure(503, 'A Stone ainda não confirmou a operação. Consulte novamente.'); });
  if (!response.ok) throw failure([400, 422].includes(response.status) ? 422 : 503,
    pdf ? 'O PDF ainda está indisponível na Stone. Consulte novamente.' : 'A Stone não confirmou a operação. Confira a conta, as permissões e os dados informados.');
  if (pdf) {
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > 2_500_000 || data.subarray(0, 5).toString() !== '%PDF-') throw failure(409, 'A Stone ainda não disponibilizou um PDF para este boleto.');
    return data;
  }
  if (response.status === 204) return null;
  const result = await response.json().catch(() => null);
  if (!result || typeof result !== 'object') throw failure(502, 'A Stone retornou uma resposta inválida.');
  return result;
}
