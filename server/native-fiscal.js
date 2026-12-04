import { failure } from './cash-gateway.js';

export function nativeConnection(mode, env = process.env) {
  const production = mode === 'production';
  if (!production && mode !== 'homologation') return null;
  const url = URL.parse((production ? env.CREMOO_FISCAL_NATIVE_PRODUCTION_URL : env.CREMOO_FISCAL_NATIVE_URL) ?? '');
  const token = production ? env.CREMOO_FISCAL_NATIVE_PRODUCTION_TOKEN : env.CREMOO_FISCAL_NATIVE_TOKEN;
  if (production && (url?.origin === URL.parse(env.CREMOO_FISCAL_NATIVE_URL ?? '')?.origin
    || token === env.CREMOO_FISCAL_NATIVE_TOKEN)) return null;
  return url?.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
    && typeof token === 'string' && token.length >= 32 ? { url, token } : null;
}

export async function nativeFiscal(path, body, { mode = 'homologation', env = process.env, fetcher = fetch, binary = false } = {}) {
  const connection = nativeConnection(mode, env);
  if (!connection) throw failure(503, 'Configure a URL HTTPS e o token do ambiente fiscal selecionado.');
  let response;
  try {
    response = await fetcher(new URL(path, connection.url), {
      method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { authorization: 'Bearer ' + connection.token, 'x-cremoo-fiscal-mode': mode,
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
  const result = await nativeFiscal('/documents/' + reference, { mode: config.mode, invoice, retry }, { mode: config.mode });
  const code = String(result.code ?? '');
  const message = typeof result.message === 'string' ? result.message.slice(0, 250) : undefined;
  const valid = result.environment === config.mode && result.cnpj === config.cnpj
    && /^\d{44}$/.test(result.key) && /^\d{15}$/.test(result.protocol) && ['100', '120', '150'].includes(code);
  if (result.status === 'authorized' && valid) {
    const { key, protocol, number, series } = result;
    return { status: 'authorized', document: { provider: 'native', reference, key, protocol, number, series, code } };
  }
  if (result.environment === config.mode && result.cnpj === config.cnpj && ['blocked', 'closed'].includes(result.status)) {
    return { status: result.status, document: { provider: 'native', reference, code, message } };
  }
  return { status: 'retry', document: { provider: 'native', reference, code, message: message ?? 'Aguardando confirmação da SEFAZ.' } };
}
