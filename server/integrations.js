import { createHash, randomUUID } from 'node:crypto';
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

export function stoneSettings(input, previous) {
  const mode = input.mode;
  const stoneCode = String(input.stoneCode ?? '').trim();
  const serial = String(input.serial ?? '').trim();
  const serviceReferer = String(input.serviceReferer ?? '').trim();
  const sameAccount = previous?.mode === mode && previous?.stoneCode === stoneCode;
  const key = String(input.key ?? '').trim() || (sameAccount ? previous.key : '');
  if (!['sandbox', 'production'].includes(mode)) throw failure(422, 'Escolha o ambiente da chave Stone.');
  if (mode === 'sandbox' && input.delivery === true && process.env.CREMOO_STONE_ALLOW_SANDBOX_CHECKOUT !== '1') {
    throw failure(422, 'Ative o checkout de testes em uma implantação separada.');
  }
  if (!/^\d{4,20}$/.test(stoneCode)) throw failure(422, 'Informe o StoneCode do estabelecimento, somente números.');
  if (serial && !/^[A-Za-z0-9-]{4,40}$/.test(serial)) throw failure(422, 'Confira o número de série da maquininha.');
  if (serviceReferer.length > 100 || /[\r\n]/.test(serviceReferer)) throw failure(422, 'Confira o identificador ServiceRefererName do Partner Hub.');
  if (!/^sk_[A-Za-z0-9_-]{6,200}$/.test(key) || key.startsWith('sk_test_') !== (mode === 'sandbox')) {
    throw failure(422, 'Informe a Secret Key Pagar.me correspondente ao ambiente selecionado.');
  }
  return { mode, stoneCode, serial, serviceReferer, key, delivery: input.delivery === true };
}

export async function checkStone(settings, fetcher = fetch) {
  const query = new URLSearchParams({ page: '1', size: '1', code: 'CREMOO-CHECK-' + randomUUID() });
  const host = settings.mode === 'sandbox' ? 'sdx-api.pagar.me' : 'api.pagar.me';
  const { status, ok, body } = await providerRequest('https://' + host + '/core/v5/orders?' + query, {
    method: 'GET',
    headers: { accept: 'application/json', authorization: 'Basic ' + Buffer.from(settings.key + ':').toString('base64') }
  }, 'Stone / Pagar.me', fetcher);
  if ([401, 403].includes(status)) throw failure(422, 'A Stone / Pagar.me recusou a chave ou a conta não tem acesso à consulta de pedidos.');
  if (!ok || !Array.isArray(body?.data)) throw failure(502, 'A Stone / Pagar.me não confirmou a consulta de conexão.');
  if (settings.delivery) {
    const links = await providerRequest('https://' + host + '/core/v5/paymentlinks?per_page=1', {
      headers: { accept: 'application/json', 'user-agent': 'CREMOO/1.0', authorization: 'Basic ' + Buffer.from(settings.key + ':').toString('base64') }
    }, 'Stone / Pagar.me', fetcher);
    if (!links.ok || !Array.isArray(links.body?.data)) throw failure(422, 'Confirme a permissão para usar links de pagamento no Pagar.me.');
  }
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
      subject: 'Cremoo · teste de integração', text: 'Teste de configuração do remetente no painel da Cremoo.' })
  }, 'Resend', fetcher);
  if ([401, 403].includes(status)) throw failure(422, 'A Resend recusou a chave ou o remetente. Confira a permissão de envio e o domínio verificado.');
  if ([400, 422].includes(status)) throw failure(422, 'A Resend recusou o remetente. Confira o endereço e a configuração do domínio.');
  if (!ok || typeof body?.id !== 'string' || !body.id) throw failure(502, 'A Resend ainda não confirmou o teste de envio.');
  return body.id;
}
