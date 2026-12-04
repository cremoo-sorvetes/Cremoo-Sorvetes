import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { failure } from './cash-gateway.js';

const minute = 60_000;
const localClients = new Map();
const localMaximum = 4096;

export function requestIp(req) {
  const forwarded = process.env.VERCEL === '1' ? req.headers['x-vercel-forwarded-for'] : undefined;
  const value = typeof forwarded === 'string' ? forwarded.trim() : '';
  if (isIP(value)) return value;
  const remote = req.socket?.remoteAddress;
  return remote && isIP(remote) ? remote : null;
}

function throttled(until) {
  return Object.assign(failure(429, 'Muitas tentativas em pouco tempo. Aguarde e tente novamente.'), {
    retryAfter: Math.max(1, Math.ceil((until - Date.now()) / 1000))
  });
}

export function protectRequest(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') throw failure(403, 'A solicitação precisa partir da plataforma.');
  const authorization = req.headers.authorization;
  if (authorization && (typeof authorization !== 'string' || authorization.length > 8192)) {
    throw failure(400, 'Cabeçalho de autorização inválido.');
  }
  if (req.method === 'POST') {
    const bytes = Number(req.headers['content-length']);
    if (bytes > 4_300_000) throw failure(413, 'O conteúdo enviado excede o tamanho aceito.');
    if (req.body != null && (typeof req.body !== 'object' || Array.isArray(req.body))) throw failure(400, 'Envie os dados em formato JSON.');
  }
  const ip = requestIp(req);
  if (!ip) return;
  const now = Date.now();
  const current = localClients.get(ip);
  if (current?.until > now) {
    if (current.count >= 360) throw throttled(current.until);
    current.count++;
    return;
  }
  if (!current && localClients.size >= localMaximum) localClients.delete(localClients.keys().next().value);
  localClients.set(ip, { count: 1, until: now + minute });
}

export async function limitAction(db, req, bucket, { userId, limit, ipLimit, windowMs = minute }) {
  if (ipLimit) {
    const ip = requestIp(req);
    if (ip) await take(db, bucket, 'ip:' + ip, ipLimit, windowMs);
  }
  if (userId) await take(db, bucket, 'user:' + userId, limit, windowMs);
}

async function take(db, bucket, subject, maximum, windowMs) {
  const secret = process.env.CREMOO_RATE_LIMIT_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw failure(503, 'Proteção da operação indisponível.');
  const id = 'rate-' + createHmac('sha256', secret).update(bucket + '\0' + subject).digest('hex');
  for (let attempt = 0; attempt < 6; attempt++) {
    const { data: row, error } = await db.from('cremoo_gateway').select('data').eq('kind', 'config').eq('id', id).maybeSingle();
    if (error) throw failure(503, 'Proteção da operação indisponível. Tente novamente.');
    const now = Date.now();
    const previous = row?.data;
    const until = Date.parse(previous?.expiresAt);
    const active = until > now;
    if (active && previous.count >= maximum) throw throttled(until);
    const next = { count: active ? previous.count + 1 : 1, expiresAt: active ? previous.expiresAt : new Date(now + windowMs).toISOString() };
    const table = db.from('cremoo_gateway');
    if (!previous) {
      const { error } = await table.insert({ kind: 'config', id, data: next });
      if (!error) return;
      if (error.code === '23505') continue;
      throw failure(503, 'Proteção da operação indisponível. Tente novamente.');
    }
    const { data: saved, error: writeError } = await table.update({ data: next }).eq('kind', 'config').eq('id', id)
      .eq('data->>count', String(previous.count)).eq('data->>expiresAt', previous.expiresAt).select('id').maybeSingle();
    if (writeError) throw failure(503, 'Proteção da operação indisponível. Tente novamente.');
    if (saved) return;
  }
  throw throttled(Date.now() + 2000);
}

export async function cleanRequestLimits(db, now = new Date()) {
  const cutoff = new Date(now.getTime() - 2 * 86400000).toISOString();
  const { data, error } = await db.from('cremoo_gateway').select('id').eq('kind', 'config')
    .like('id', 'rate-%').lt('data->>expiresAt', cutoff).limit(500);
  if (error || !data?.length) return;
  await db.from('cremoo_gateway').delete().eq('kind', 'config').in('id', data.map(row => row.id)).lt('data->>expiresAt', cutoff);
}
