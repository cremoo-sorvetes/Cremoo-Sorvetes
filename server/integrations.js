import { createHash } from 'node:crypto';
import { failure } from './cash-gateway.js';

async function providerRequest(url, options, provider, fetcher) {
  let response;
  try {
    response = await fetcher(url, { ...options, signal: AbortSignal.timeout(8500), redirect: 'error' });
  } catch {
    throw failure(503, `Não foi possível conectar à ${provider}. Tente novamente.`);
  }
  if (response.status === 429) throw failure(429, `A ${provider} limitou as consultas. Tente novamente em instantes.`);
  return { status: response.status, ok: response.ok, body: await response.json().catch(() => null) };
}

export function resendSettings(input, previous) {
  const sender = String(input.sender ?? '').trim().toLowerCase();
  const name = String(input.name ?? '').trim();
  const key = String(input.key ?? '').trim() || previous?.key || '';
  if (sender.length > 254 || !/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+$/i.test(sender)) {
    throw failure(422, 'Informe um e-mail remetente válido.');
  }
  if (!name || name.length > 80 || /[<>\r\n]/.test(name)) throw failure(422, 'Informe o nome de exibição do remetente.');
  if (!/^re_[A-Za-z0-9_-]{8,200}$/.test(key)) throw failure(422, 'Informe uma chave de API válida da Resend.');
  return { sender, name, key };
}

export async function checkResend(settings, fetcher = fetch) {
  // A stable key lets a retry recover a successful test whose response was lost.
  const hash = createHash('sha256').update(JSON.stringify([settings.key, settings.sender, settings.name, new Date().toISOString().slice(0, 10)])).digest('hex');
  const { status, ok, body } = await providerRequest('https://api.resend.com/emails', {
    method: 'POST',
    headers: { accept: 'application/json', authorization: 'Bearer ' + settings.key,
      'content-type': 'application/json', 'idempotency-key': 'cremoo-sender-check/' + hash },
    body: JSON.stringify({ from: settings.name + ' <' + settings.sender + '>', to: ['delivered@resend.dev'],
      subject: 'MooBerry · teste de integração', text: 'Teste de configuração do remetente no painel da MooBerry.' })
  }, 'Resend', fetcher);
  if ([401, 403].includes(status)) throw failure(422, 'A Resend recusou a chave ou o remetente. Confira a permissão de envio e o domínio verificado.');
  if ([400, 422].includes(status)) throw failure(422, 'A Resend recusou o remetente. Confira o endereço e a configuração do domínio.');
  if (!ok || typeof body?.id !== 'string' || !body.id) throw failure(502, 'A Resend ainda não confirmou o teste de envio.');
  return body.id;
}
