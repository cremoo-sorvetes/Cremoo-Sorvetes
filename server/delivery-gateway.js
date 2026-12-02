import { timingSafeEqual } from 'node:crypto';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { asaas, body, failure, gatewayDirectory, read, save } from './cash-gateway.js';
import { onlineMethods } from '../src/delivery-payment.js';

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const finalStates = ['paid', 'cancelled', 'expired', 'failed'];
const checkoutEvents = { CHECKOUT_PAID: 'paid', CHECKOUT_CANCELED: 'cancelled', CHECKOUT_EXPIRED: 'expired' };
const settled = new Set(['CONFIRMED', 'RECEIVED']);

export function deliveryGateway({ directory = gatewayDirectory, request = fetch, webhookToken = process.env.CREMOO_ASAAS_WEBHOOK_TOKEN } = {}) {
  const paymentsDirectory = join(directory, 'delivery');
  const pathFor = id => join(paymentsDirectory, id.toLowerCase() + '.json');
  const configPath = join(directory, 'settings.json');
  const locks = new Map();

  function serial(id, action) {
    const task = (locks.get(id) ?? Promise.resolve()).catch(() => {}).then(action);
    locks.set(id, task);
    return task.finally(() => { if (locks.get(id) === task) locks.delete(id); });
  }

  function result(record) {
    if (!record) return { state: 'new' };
    const { state, checkoutId, mode, paidAt } = record;
    const site = mode === 'sandbox' ? 'https://sandbox.asaas.com' : 'https://asaas.com';
    return { state, paidAt, mode, ...(checkoutId && state === 'pending' && { url: site + '/checkoutSession/show?id=' + encodeURIComponent(checkoutId) }) };
  }

  async function call(record, path, payload) {
    const config = await read(configPath);
    if (!config?.key || config.mode !== record.mode) throw failure(409, 'Confira o ambiente do gateway Asaas em Configurações.');
    try { return await asaas(config, path, payload, request); }
    catch (error) {
      if (error.rejected || error.status === 502) {
        error.message = error.rejected ? 'O Asaas recusou a solicitação. Confira a configuração do gateway.'
          : 'O Asaas ainda não confirmou a solicitação. Consulte este mesmo pagamento antes de tentar novamente.';
      }
      throw error;
    }
  }

  async function update(record, state) {
    const next = { ...record, state, ...(state === 'paid' && { paidAt: new Date().toISOString() }) };
    await save(pathFor(record.id), next);
    return next;
  }

  async function check(record) {
    if (!record?.checkoutId || finalStates.includes(record.state)) return record;
    const query = new URLSearchParams({ checkoutSession: record.checkoutId, limit: '10' });
    const { data } = await call(record, '/payments?' + query, null);
    if (!Array.isArray(data)) throw failure(502, 'O Asaas retornou uma consulta inválida.');
    const approved = data.find(payment => (payment.checkoutSession == null || payment.checkoutSession === record.checkoutId)
      && payment.billingType === record.billingType && Math.round(Number(payment.value) * 100) === record.total
      && !payment.deleted && settled.has(payment.status));
    return approved ? update(record, 'paid') : record;
  }

  async function start(input, existing, origin) {
    const { id, method, total, number } = input;
    const billingType = Object.hasOwn(onlineMethods, method) && onlineMethods[method];
    if (!billingType || !Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(number) || number < 1) {
      throw failure(400, 'Confira a forma de pagamento e o valor deste pedido.');
    }
    if (existing) {
      if (existing.checkoutId && (existing.total !== total || existing.billingType !== billingType)) {
        throw failure(409, 'Este pagamento já está associado a outro valor ou modalidade.');
      }
      return result(await check(existing));
    }
    const config = await read(configPath);
    if (!config?.key) throw failure(409, 'O pagamento online está indisponível. A loja precisa configurar o gateway Asaas.');
    const record = { id, billingType, total, mode: config.mode, state: 'starting' };
    const returnUrl = new URL(process.env.CREMOO_DELIVERY_RETURN_URL || origin);
    returnUrl.hash = '/history';
    const callback = { successUrl: returnUrl.href, cancelUrl: returnUrl.href, expiredUrl: returnUrl.href };
    try { await writeFile(pathFor(id), JSON.stringify(record), { mode: 0o600, flag: 'wx' }); }
    catch (error) { if (error.code === 'EEXIST') return result(await read(pathFor(id))); throw error; }
    try {
      const checkout = await call(record, '/checkouts', {
        billingTypes: [billingType], chargeTypes: ['DETACHED'], minutesToExpire: 30, callback,
        externalReference: 'cremoo-delivery-' + id,
        items: [{ name: 'Cremoo · Pedido #' + number, quantity: 1, value: total / 100 }]
      });
      if (!uuid.test(checkout.id)) throw failure(502, 'O Asaas ainda não retornou o identificador do pagamento.');
      return result(await update({ ...record, checkoutId: checkout.id }, 'pending'));
    } catch (error) {
      if (error.rejected) return result(await update(record, 'failed'));
      throw error;
    }
  }

  async function cancel(id, existing) {
    if (!existing) {
      const record = { id, state: 'cancelled' };
      try { await writeFile(pathFor(id), JSON.stringify(record), { mode: 0o600, flag: 'wx' }); return result(record); }
      catch (error) { if (error.code === 'EEXIST') return result(await read(pathFor(id))); throw error; }
    }
    const record = await check(existing);
    if (finalStates.includes(record.state)) return result(record);
    if (!record.checkoutId) throw failure(409, 'A criação ainda está em verificação. Consulte a loja antes de fazer outro pagamento.');
    await call(record, '/checkouts/' + record.checkoutId + '/cancel', {});
    return result(await update(record, 'cancelled'));
  }

  async function webhook(req) {
    const sent = req.headers['asaas-access-token'];
    if (!webhookToken || typeof sent !== 'string' || Buffer.byteLength(webhookToken) !== Buffer.byteLength(sent)
      || !timingSafeEqual(Buffer.from(webhookToken), Buffer.from(sent))) throw failure(403, 'Webhook não autorizado.');
    const { event, checkout } = await body(req);
    const state = Object.hasOwn(checkoutEvents, event) && checkoutEvents[event];
    if ((!state && event !== 'CHECKOUT_CREATED') || !uuid.test(checkout?.id)) return {};
    const reference = checkout.externalReference?.match(/^cremoo-delivery-(.+)$/)?.[1];
    const files = uuid.test(reference) ? [reference + '.json'] : await readdir(paymentsDirectory);
    for (const file of files) {
      const id = file.replace(/\.json$/, '');
      if (!uuid.test(id)) continue;
      const stored = await read(pathFor(id));
      if (!stored || (stored.checkoutId ? stored.checkoutId !== checkout.id : id !== reference || stored.state !== 'starting')) continue;
      await serial(id, async () => {
        const current = await read(pathFor(id));
        if (!current || finalStates.includes(current.state) || (current.checkoutId && current.checkoutId !== checkout.id)) return;
        const linked = { ...current, checkoutId: checkout.id };
        if (state === 'paid') {
          await save(pathFor(id), { ...linked, state: 'pending' });
          await check(linked); // Confirma modalidade, sessão e valor na API.
        } else await update(linked, state || 'pending');
      });
      break;
    }
    return {};
  }

  function install(server) {
    server.middlewares.use(async (req, res, next) => {
      const path = req.url?.split('?')[0];
      if (!path?.startsWith('/api/delivery-payment/')) return next();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      const send = (status, data) => { res.statusCode = status; res.end(JSON.stringify(data)); };
      if (req.method !== 'POST') return send(405, { error: 'Método não permitido.' });
      try {
        if (path === '/api/delivery-payment/webhook') {
          await mkdir(paymentsDirectory, { recursive: true, mode: 0o700 });
          return send(200, await webhook(req));
        }
        const origin = 'http://' + req.headers.host;
        const local = /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress)
          && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host);
        if (!local || req.headers.origin !== origin || req.headers['content-type']?.split(';')[0] !== 'application/json') {
          throw failure(403, 'Acesse o checkout pelo endereço local da loja.');
        }
        const input = await body(req);
        if (!uuid.test(input?.id)) throw failure(400, 'Identificador de pagamento inválido.');
        const id = input.id.toLowerCase();
        const action = path.split('/').at(-1);
        if (!['start', 'status', 'cancel'].includes(action)) throw failure(404, 'Operação não encontrada.');
        await mkdir(paymentsDirectory, { recursive: true, mode: 0o700 });
        return send(200, await serial(id, async () => {
          const existing = await read(pathFor(id));
          if (action === 'start') return start({ ...input, id }, existing, origin);
          if (action === 'cancel') return cancel(id, existing);
          return result(await check(existing));
        }));
      } catch (error) {
        return send(error.status ?? 500, { error: error.status ? error.message : 'Não foi possível consultar o pagamento.' });
      }
    });
  }
  return { name: 'cremoo-delivery-gateway', configureServer: install, configurePreviewServer: install };
}
