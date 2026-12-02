import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cashDate } from '../src/cash-closing.js';

const endpoints = { sandbox: 'https://api-sandbox.asaas.com/v3', production: 'https://api.asaas.com/v3' };
export const gatewayDirectory = join(process.env.LOCALAPPDATA || homedir(), 'Cremoo', 'cash-gateway');

export function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

export async function read(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

export async function save(path, value) {
  const temp = path + '.' + randomUUID();
  await writeFile(temp, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
  await rename(temp, path);
}

export async function body(request) {
  let content = '';
  for await (const chunk of request) {
    content += chunk;
    if (content.length > 8192) throw failure(413, 'Solicitação muito grande.');
  }
  try { return JSON.parse(content); }
  catch { throw failure(400, 'Dados inválidos.'); }
}

function publicSettings(config) {
  return config ? { provider: 'Asaas', mode: config.mode, payer: config.payer, days: config.days } : null;
}

export async function asaas(config, path, payload, request) {
  let response;
  try {
    response = await request(endpoints[config.mode] + path, {
      method: payload ? 'POST' : 'GET', redirect: 'error',
      headers: { 'User-Agent': 'Cremoo/1.0', access_token: config.key, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: payload && JSON.stringify(payload), signal: AbortSignal.timeout(10_000)
    });
  } catch {
    throw failure(502, 'O Asaas não respondeu. Verifique a conexão e consulte o boleto novamente.');
  }
  if ([400, 401, 403, 404, 422, 429].includes(response.status)) {
    const message = response.status === 429 ? 'Limite de consultas do Asaas atingido. Aguarde e tente novamente.'
      : 'O Asaas recusou a solicitação. Confira a chave, o pagador, o ambiente e os limites de emissão da conta.';
    throw Object.assign(failure(422, message), { rejected: true });
  }
  if (!response.ok) throw failure(502, 'O Asaas não confirmou a solicitação. Consulte o boleto novamente.');
  try { return await response.json(); }
  catch { throw failure(502, 'O Asaas retornou uma resposta inválida. Consulte novamente.'); }
}

export function cashGateway({ directory = gatewayDirectory, request = fetch } = {}) {
  const configPath = join(directory, 'settings.json');
  const busy = new Set();

  async function configure(input) {
    const old = await read(configPath);
    const { mode, payer, key } = input ?? {};
    const days = Number(input?.days);
    if (!Object.hasOwn(endpoints, mode) || !/^cus_[a-zA-Z0-9]+$/.test(payer) || !Number.isInteger(days) || days < 1 || days > 30) {
      throw failure(400, 'Informe um ambiente, o ID do pagador e um vencimento válido.');
    }
    const secret = (typeof key === 'string' && key.trim()) || (old?.mode === mode && old.key);
    if (!secret || secret.length > 512) throw failure(400, 'Informe a chave de API do ambiente selecionado.');
    const config = { mode, payer, days, key: secret };
    await asaas(config, '/customers/' + payer, null, request);
    await save(configPath, config);
    return publicSettings(config);
  }

  async function issue(input) {
    const { id, opening, notes, day } = input ?? {};
    if (!/^[0-9a-f-]{36}$/i.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(day)
      || ![opening, notes].every(amount => Number.isSafeInteger(amount) && amount >= 0) || notes <= opening) {
      throw failure(400, 'O fechamento não tem valor em cédulas para depósito.');
    }
    const path = join(directory, id.toLowerCase() + '.json');
    const value = (notes - opening) / 100;
    const previous = await read(path);
    if (previous && previous.value !== value) throw failure(409, 'Este fechamento já tem uma tentativa de emissão com outro valor.');
    if (previous?.pdfUrl) return previous;
    const config = await read(configPath);
    if (!config) throw failure(409, 'Cadastre o gateway em Configurações para emitir o boleto.');
    if (previous && (previous.mode !== config.mode || previous.payer !== config.payer)) {
      throw failure(409, 'Retorne ao ambiente e pagador da primeira tentativa para consultar este boleto.');
    }
    const externalReference = 'cremoo-caixa-' + id.toLowerCase();
    const query = new URLSearchParams({ externalReference, limit: '2' });
    const existing = await asaas(config, '/payments?' + query, null, request);
    if (!Array.isArray(existing.data) || existing.data.length > 1 || existing.hasMore) {
      throw failure(409, 'Confira a situação deste boleto no Asaas antes de continuar.');
    }
    let payment = existing.data[0];
    if (!payment) {
      if (previous?.status === 'pending') throw failure(409, 'A primeira emissão ainda está sem confirmação. Confira a referência ' + externalReference + ' no Asaas e consulte novamente.');
      const due = new Date(cashDate(Date.now()) + 'T12:00:00Z');
      due.setUTCDate(due.getUTCDate() + config.days);
      const dueDate = due.toISOString().slice(0, 10);
      const attempt = { status: 'pending', value, mode: config.mode, payer: config.payer };
      try {
        if (!previous) await writeFile(path, JSON.stringify(attempt), { mode: 0o600, flag: 'wx' });
        else await save(path, attempt);
      } catch (error) {
        if (error.code === 'EEXIST') throw failure(409, 'Já há uma emissão em andamento para este fechamento.');
        throw error;
      }
      try {
        payment = await asaas(config, '/payments', {
          customer: config.payer, billingType: 'BOLETO', value, dueDate, externalReference, description: 'Cremoo · depósito do caixa ' + day
        }, request);
      } catch (error) {
        if (error.rejected) await save(path, { ...attempt, status: 'rejected' });
        throw error;
      }
    }
    const pdfUrl = URL.parse(payment.bankSlipUrl ?? '');
    if (payment.billingType !== 'BOLETO' || payment.customer !== config.payer || Number(payment.value) !== value
      || payment.externalReference !== externalReference || !payment.id || pdfUrl?.protocol !== 'https:'
      || (pdfUrl.hostname !== 'asaas.com' && !pdfUrl.hostname.endsWith('.asaas.com'))) {
      throw failure(409, 'O Asaas ainda não retornou um PDF válido para este fechamento. Consulte novamente.');
    }
    const result = { value, mode: config.mode, paymentId: payment.id, pdfUrl: pdfUrl.href, dueDate: payment.dueDate };
    await save(path, result);
    return result;
  }

  function install(server) {
    server.middlewares.use(async (req, res, next) => {
      const path = req.url?.split('?')[0];
      if (!path?.startsWith('/api/cash-gateway/')) return next();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      const send = (status, data) => { res.statusCode = status; res.end(JSON.stringify(data)); };
      const local = /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress)
        && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host);
      if (!local) return send(403, { error: 'Acesse o painel pelo localhost para usar o gateway.' });
      if (req.method === 'POST' && (req.headers.origin !== 'http://' + req.headers.host
        || req.headers['content-type']?.split(';')[0] !== 'application/json')) {
        return send(403, { error: 'Origem da solicitação não permitida.' });
      }
      try {
        if (path.endsWith('/settings') && req.method === 'GET') return send(200, publicSettings(await read(configPath)));
        if (req.method !== 'POST' || !['/api/cash-gateway/settings', '/api/cash-gateway/issue'].includes(path)) {
          return send(404, { error: 'Operação não encontrada.' });
        }
        const input = await body(req);
        const configuring = path.endsWith('/settings');
        const lock = configuring ? 'settings' : String(input?.id).toLowerCase();
        if (busy.has('settings') || busy.has(lock) || (configuring && busy.size)) return send(409, { error: 'Já há uma operação em andamento. Aguarde e tente novamente.' });
        busy.add(lock);
        try {
          await mkdir(directory, { recursive: true, mode: 0o700 });
          return send(200, await (configuring ? configure(input) : issue(input)));
        } finally { busy.delete(lock); }
      } catch (error) {
        return send(error.status ?? 500, { error: error.status ? error.message : 'Não foi possível salvar os dados do gateway.' });
      }
    });
  }

  return { name: 'cremoo-cash-gateway', configureServer: install, configurePreviewServer: install };
}
