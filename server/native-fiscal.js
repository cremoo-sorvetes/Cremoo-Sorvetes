import { failure } from './cash-gateway.js';

export function nativeAvailable(env = process.env) {
  const url = URL.parse(env.CREMOO_FISCAL_NATIVE_URL ?? '');
  return url?.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
    && typeof env.CREMOO_FISCAL_NATIVE_TOKEN === 'string' && env.CREMOO_FISCAL_NATIVE_TOKEN.length >= 32;
}

export async function nativeFiscal(path, body, { env = process.env, fetcher = fetch, binary = false } = {}) {
  if (!nativeAvailable(env)) throw failure(503, 'Configure o serviço próprio com HTTPS e um token no servidor.');
  let response;
  try {
    response = await fetcher(new URL(path, env.CREMOO_FISCAL_NATIVE_URL), {
      method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { authorization: 'Bearer ' + env.CREMOO_FISCAL_NATIVE_TOKEN,
        ...(body !== undefined && { 'content-type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) })
    });
  } catch { throw failure(503, 'O serviço fiscal próprio está indisponível.'); }
  if (response.ok && binary) return response;
  const result = await response.json().catch(() => null);
  if ([400, 409, 422].includes(response.status) && typeof result?.error === 'string') {
    throw failure(422, result.error.slice(0, 300));
  }
  if (!response.ok || !result || typeof result !== 'object') throw failure(502, 'O serviço fiscal próprio não confirmou a operação.');
  return result;
}

export async function submitNativeNfce(config, reference, invoice, retry) {
  const result = await nativeFiscal('/documents/' + reference, { mode: config.mode, invoice, retry });
  const code = String(result.code ?? '');
  const message = typeof result.message === 'string' ? result.message.slice(0, 250) : undefined;
  const valid = result.environment === config.mode && result.cnpj === config.cnpj
    && /^\d{44}$/.test(result.key) && /^\d{15}$/.test(result.protocol) && ['100', '120', '150'].includes(code);
  if (result.status === 'authorized' && valid) {
    const { key, protocol, number, series } = result;
    return { status: 'authorized', document: { provider: 'native', reference, key, protocol, number, series, code } };
  }
  if (['blocked', 'closed'].includes(result.status)) {
    return { status: result.status, document: { provider: 'native', reference, code, message } };
  }
  return { status: 'retry', document: { provider: 'native', reference, code, message: message ?? 'Aguardando confirmação da SEFAZ.' } };
}
