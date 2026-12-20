import { timingSafeEqual } from 'node:crypto';
import { cloudDatabase, identity, isStaff, jsonHandler, loadShop, readGateway, requireStaff, writeGateway } from '../server/cloud-store.js';
import { fiscalColumns, fiscalConfig, fiscalProviderKey, fiscalTable, processFiscalOrder, retryFiscalQueue, validateFiscalSettings, verifyFiscalToken } from '../server/fiscal.js';
import { failure } from '../server/cash-gateway.js';
import { nativeConnection, nativeFiscal } from '../server/native-fiscal.js';
import { limitAction } from '../server/request-limits.js';
import { fiscalReceiptEmail, fiscalReceiptEmailStatus, retryFiscalReceiptEmails } from '../server/fiscal-mail.js';
import { paidAddonProducts } from '../src/paid-addons.js';
import { notifyFiscalDocument, notifyShopConfig } from '../server/shop-signals.js';
import { canOperate, requireOperator } from '../server/terminals.js';
import { orderInOperatorScope } from '../server/store-scope.js';

const publicSettings = config => {
  if (!config) return null;
  const { key, ...settings } = config;
  return { ...settings, hasKey: Boolean(key) };
};

export default jsonHandler(async req => {
  const db = cloudDatabase();
  if (req.method === 'POST' && req.query?.worker === 'native') {
    const mode = req.query.mode ?? 'homologation';
    const connection = nativeConnection(mode);
    const received = Buffer.from(typeof req.headers.authorization === 'string' ? req.headers.authorization : '');
    const expected = Buffer.from('Bearer ' + (connection?.token ?? ''));
    if (!connection || received.length !== expected.length || !timingSafeEqual(expected, received)) {
      throw failure(401, 'Processador fiscal não autorizado.');
    }
    await retryFiscalQueue(db, 'native', mode);
    if (mode === 'production') await retryFiscalReceiptEmails(db);
    return { ok: true };
  }
  const user = await identity(db, req);
  const orderId = req.query?.order;
  const provider = req.query?.provider;
  if (provider != null && !['native', 'focus'].includes(provider)) throw failure(400, 'Emissor inválido.');
  if (req.method === 'GET' && orderId) {
    if (typeof orderId !== 'string' || !/^\d{1,16}$/.test(orderId)) throw failure(400, 'Pedido inválido.');
    if (!canOperate(user)) {
      const { data } = await loadShop(db);
      if (!data.orders.some(order => String(order.id) === orderId && order.customerId === user.id && order.onlinePayment?.state === 'paid')) {
        throw failure(404, 'Pedido indisponível.');
      }
    }
    if (user.terminal) {
      const { data: shop } = await loadShop(db);
      const order = shop.orders.find(item => String(item.id) === orderId);
      if (!order || !orderInOperatorScope(shop, user, order)) throw failure(404, 'Pedido indisponível.');
    }
    const { data, error } = await fiscalTable(db).select(fiscalColumns).eq('order_id', orderId).maybeSingle();
    if (error) throw failure(503, 'A fila fiscal está indisponível.');
    if (!canOperate(user) && (data?.status !== 'authorized' || data.environment !== 'production')) return { invoice: null };
    const file = req.query.file;
    if (file) {
      if (req.query.reprint === '1') {
        requireOperator(user);
        if (!['pdf58', 'pdf80'].includes(file)) throw failure(400, 'Selecione a largura da bobina.');
        if (data?.status !== 'authorized' || data.environment !== 'production') {
          const [{ data: shop }, config] = await Promise.all([loadShop(db), fiscalConfig(db)]);
          const order = shop.orders.find(item => String(item.id) === orderId);
          if (!order) throw failure(404, 'Pedido indisponível.');
          if (order.status === 'Cancelado' || (order.channel === 'PDV' ? order.status !== 'Concluído' : order.onlinePayment?.state !== 'paid')) {
            throw failure(409, 'A reimpressão está disponível para pedidos pagos e não cancelados.');
          }
          if ((config?.enabled && config.mode === 'production' && (order.channel === 'PDV' ? config.pdv : config.delivery))
            || data?.environment === 'production') {
            throw failure(409, 'A nota fiscal deste pedido ainda não está disponível para reimpressão. Confira o status fiscal do pedido.');
          }
          return { demo: true };
        }
      }
      const accessible = data?.status === 'authorized' || (isStaff(user) && file === 'xml' && data?.status === 'closed' && data.document?.protocol);
      if (!['xml', 'pdf58', 'pdf80'].includes(file) || !accessible) {
        throw failure(404, 'Arquivo fiscal indisponível.');
      }
      if (data.document?.provider !== 'native') {
        if (!canOperate(user) || file === 'xml' || !data.document?.danfe) throw failure(404, 'Arquivo fiscal indisponível.');
        await limitAction(db, req, 'fiscal-thermal-print', { userId: user.id, limit: 20 });
        const { focusThermalPdf } = await import('../server/focus-thermal.js');
        const pdf = await focusThermalPdf(data.document.danfe, data.environment, Number(file.slice(3)));
        return { file: Buffer.from(pdf).toString('base64') };
      }
      const response = await nativeFiscal('/documents/CREMOONFCE' + orderId + '/' + file, undefined, { mode: data.environment, binary: true });
      return { file: Buffer.from(await response.arrayBuffer()).toString('base64') };
    }
    const email = isStaff(user) && data?.channel === 'Delivery' && data.status === 'authorized' && data.environment === 'production'
      ? await fiscalReceiptEmailStatus(db, orderId) : null;
    return { invoice: data && { ...data, ...(email && { email }) } };
  }
  requireStaff(user);
  if (req.method === 'GET') {
    const activeProvider = (await readGateway(db, 'config', 'fiscal-provider'))?.provider ?? 'focus';
    const config = await fiscalConfig(db, provider ?? activeProvider);
    const modelConfig = provider === 'native' && !config ? await fiscalConfig(db, 'focus') : null;
    const queue = fiscalTable(db).select(fiscalColumns).order('confirmed_at', { ascending: false }).limit(30);
    if (config?.startedAt) {
      const channels = [config.pdv && 'PDV', config.delivery && 'Delivery'].filter(Boolean);
      if (channels.length) queue.or('environment.not.is.null,and(confirmed_at.gte.' + config.startedAt + ',channel.in.(' + channels.join(',') + '))');
      else queue.not('environment', 'is', null);
    } else queue.not('environment', 'is', null);
    const { data: rows, error } = await queue;
    return { settings: publicSettings(config) ?? (modelConfig && { rules: modelConfig.rules, models: modelConfig.models }),
      activeProvider, nativeConfigured: {
        homologation: Boolean(nativeConnection('homologation')), production: Boolean(nativeConnection('production'))
      }, rows: rows ?? [], storageReady: !error };
  }
  if (req.method !== 'POST') throw failure(405, 'Método não permitido.');
  await limitAction(db, req, 'fiscal-change', { userId: user.id, limit: 22 });
  const body = req.body ?? {};
  if (body.action === 'send-receipt') return { email: await fiscalReceiptEmail(db, body.orderId, { immediate: true }) };
  if (body.action === 'retry') {
    if (typeof body.orderId !== 'string' || !/^\d{1,16}$/.test(body.orderId)) throw failure(400, 'Pedido inválido.');
    return { invoice: (await processFiscalOrder(db, body.orderId, { retry: true })) ?? null };
  }
  const mode = body.mode ?? 'homologation';
  if (body.action === 'native-status') return nativeFiscal('/status', {}, { mode });
  if (body.action === 'native-logs') return nativeFiscal('/logs', undefined, { mode });
  if (body.action === 'native-export') {
    const response = await nativeFiscal('/export', { month: body.month }, { mode, binary: true });
    return { file: Buffer.from(await response.arrayBuffer()).toString('base64') };
  }
  if (body.action === 'native-certificate') {
    if (typeof body.pfx !== 'string' || body.pfx.length > 350000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.pfx)
      || typeof body.password !== 'string' || !body.password || body.password.length > 200) throw failure(400, 'Confira o certificado A1 e a senha.');
    const result = await nativeFiscal('/certificate', { pfx: body.pfx, password: body.password }, { mode });
    await notifyShopConfig(db, 'native-nfce');
    return result;
  }
  if (body.action === 'native-cancel' || body.action === 'native-inutilize') {
    if (body.action === 'native-inutilize') {
      return nativeFiscal('/inutilize', { first: body.first, last: body.last, justification: body.justification }, { mode });
    }
    if (typeof body.orderId !== 'string' || !/^\d{1,16}$/.test(body.orderId)) throw failure(400, 'Pedido inválido.');
    const { data: row, error } = await fiscalTable(db).select(fiscalColumns).eq('order_id', body.orderId).maybeSingle();
    if (error) throw failure(503, 'A fila fiscal está indisponível.');
    if (row?.document?.provider !== 'native' || !['authorized', 'closed'].includes(row.status)) throw failure(409, 'Nota do emissor próprio indisponível.');
    if (mode !== row.environment) throw failure(409, 'O ambiente do documento mudou. Atualize o histórico.');
    const result = await nativeFiscal('/documents/CREMOONFCE' + body.orderId + '/cancel', { justification: body.justification }, { mode: row.environment });
    if (result.status === 'closed') {
      const { error: writeError } = await fiscalTable(db).update({ status: 'closed', document: { ...row.document, message: result.message } }).eq('order_id', body.orderId);
      if (writeError) throw failure(503, 'O evento foi recebido pelo emissor. Consulte novamente para reconciliar a nota no painel.');
      const order = row.channel === 'Delivery' ? (await loadShop(db)).data.orders.find(item => String(item.id) === body.orderId) : null;
      await notifyFiscalDocument(db, order);
    }
    return result;
  }
  if (body.action !== 'settings') throw failure(400, 'Operação fiscal inválida.');
  const selectedProvider = provider ?? 'focus';
  const [{ data }, previous, selection] = await Promise.all([loadShop(db), fiscalConfig(db, selectedProvider), readGateway(db, 'config', 'fiscal-provider')]);
  const addons = paidAddonProducts(data).map(addon => ({ ...addon, active: false }));
  const next = validateFiscalSettings(body, previous, [...data.products, ...addons], selectedProvider);
  const activeProvider = selection?.provider ?? 'focus';
  if (selectedProvider === 'native') next.key = '';
  if (selectedProvider === 'focus' && next.key && (next.key !== previous?.key || !previous?.enabled && next.enabled)) await verifyFiscalToken(next);
  if (selectedProvider === 'native' && next.enabled) {
    const active = activeProvider === 'focus' && await fiscalConfig(db, 'focus');
    if (next.mode === 'homologation') {
      if (process.env.CREMOO_FISCAL_NATIVE_ALLOW_SHOP_TESTS !== '1') throw failure(409, 'Habilite a homologação somente em uma implantação de testes.');
      if (active?.enabled && active.mode === 'production') throw failure(409, 'A emissão real pela Focus está ativa. Use uma loja de homologação separada.');
    } else {
      if ((!previous?.enabled || previous.mode !== 'production' || activeProvider !== 'native' || previous.cnpj !== next.cnpj)
        && body.confirmProduction !== true) throw failure(409, 'Confirme a ativação de notas reais no painel.');
      if (process.env.CREMOO_FISCAL_NATIVE_ALLOW_SHOP_TESTS === '1') throw failure(409, 'Use uma implantação de produção separada.');
      const evidence = await nativeFiscal('/validation', undefined, { mode: 'homologation' });
      if (evidence.environment !== 'homologation' || evidence.cnpj !== next.cnpj || evidence.authorized !== true) {
        throw failure(409, 'Autorize primeiro uma NFC-e pelo emissor próprio em homologação para este CNPJ.');
      }
    }
    const check = await nativeFiscal('/status', {}, { mode: next.mode });
    if (check.environment !== next.mode || check.cnpj !== next.cnpj || check.serviceCode !== '107') {
      throw failure(409, 'Confira o CNPJ, o certificado e a disponibilidade da SEFAZ no ambiente selecionado.');
    }
  }
  if (next.enabled) {
    const { error, count } = await fiscalTable(db).select('order_id', { head: true, count: 'exact' })
      .eq('environment', 'homologation').eq('issuer', next.cnpj).eq('status', 'authorized');
    if (error) throw failure(503, 'Aplique a migração fiscal no Supabase antes de ativar.');
    if (selectedProvider === 'focus' && next.mode === 'production' && !count) throw failure(409, 'Autorize primeiro uma NFC-e em homologação para este CNPJ.');
  }
  const sameConfiguration = selectedProvider === activeProvider && next.mode === previous?.mode && next.cnpj === previous.cnpj;
  next.startedAt = sameConfiguration && previous.startedAt || (next.enabled ? new Date().toISOString() : null);
  await writeGateway(db, 'config', fiscalProviderKey(selectedProvider), next);
  if (next.enabled && selectedProvider !== activeProvider) await writeGateway(db, 'config', 'fiscal-provider', { provider: selectedProvider });
  return { settings: publicSettings(next), activeProvider: next.enabled ? selectedProvider : activeProvider };
});
