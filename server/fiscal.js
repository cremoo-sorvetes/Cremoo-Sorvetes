import { randomUUID } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { fiscalCnpj, fiscalCpf, fiscalModelFields, fiscalProductFields, incompleteFiscalFields, validFiscalField } from '../src/fiscal-fields.js';
import { orderPayments } from '../src/store.js';
import { asaas, failure } from './cash-gateway.js';
import { loadShop, readGateway } from './cloud-store.js';
import { submitNativeNfce } from './native-fiscal.js';
import { fiscalReceiptEmail } from './fiscal-mail.js';
import { stoneFiscalAuthorization } from './stone-checkout.js';
import { mercadoConfig, mercadoGateway, mercadoPayment, mercadoReference, mpRequest } from './mercado-pago.js';
import { onlineMethods } from '../src/delivery-payment.js';
import { notifyFiscalDocument } from './shop-signals.js';

export const fiscalProviderKey = provider => provider === 'native' ? 'native-nfce' : 'focus-nfce';
export async function fiscalConfig(db, provider) {
  const active = provider ?? (await readGateway(db, 'config', 'fiscal-provider'))?.provider ?? 'focus';
  const config = await readGateway(db, 'config', fiscalProviderKey(active));
  return config ? { ...config, provider: active } : null;
}
export const fiscalTable = db => db.from('cremoo_fiscal_payments');
export const fiscalColumns = 'order_id,channel,confirmed_at,status,environment,document';
const hosts = { homologation: 'https://homologacao.focusnfe.com.br', production: 'https://api.focusnfe.com.br' };
const cents = amount => (amount / 100).toFixed(2);
const sameCity = (first, second) => first.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
  === second.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
const fiscalIssue = message => failure(422, message);
const nativeTaxSupported = rule => ['102', '103', '300', '400'].includes(rule.icms_situacao_tributaria)
  && /^0[4-9]$/.test(rule.pis_situacao_tributaria) && /^0[4-9]$/.test(rule.cofins_situacao_tributaria);

export function addonFiscalReady(config, id) {
  const rule = config.rules?.[id];
  return !incompleteFiscalFields(rule, config.regime).length && (config.provider !== 'native' || nativeTaxSupported(rule));
}

function validateFiscalFields(source, fields, label, regime) {
  return Object.fromEntries(fields.flatMap(field => {
    const value = String(source?.[field.name] ?? '').trim();
    if (!value) return [];
    if (!validFiscalField(field, value, regime)) throw fiscalIssue(`${label} · Confira ${field.label}.`);
    return [[field.name, value]];
  }));
}

function validateFiscalModels(models) {
  if (!Array.isArray(models) || models.length > 100) throw fiscalIssue('Confira a lista de modelos fiscais.');
  const ids = new Set();
  const names = new Set();
  return models.map(model => {
    const id = model?.id;
    const name = typeof model?.name === 'string' ? model.name.trim() : '';
    const nameKey = name.toLocaleLowerCase('pt-BR');
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id) || !name || name.length > 64 || ids.has(id) || names.has(nameKey)) {
      throw fiscalIssue('Use um nome diferente para cada modelo fiscal, com até 64 caracteres.');
    }
    const fields = validateFiscalFields(model.fields, fiscalModelFields, name);
    if (!Object.keys(fields).length) throw fiscalIssue(`Informe pelo menos um dado fiscal no modelo ${name}.`);
    ids.add(id);
    names.add(nameKey);
    return { id, name, fields };
  });
}

export function validateFiscalSettings(input, previous, products, provider = 'focus') {
  const cnpj = fiscalCnpj(input.cnpj);
  const key = String(input.key ?? '').trim() || (input.mode === previous?.mode && cnpj === previous.cnpj ? previous.key : '');
  const city = String(input.city ?? '').trim();
  const municipality = String(input.municipality ?? '').trim();
  const nature = String(input.nature ?? '').trim();
  const regime = String(input.regime ?? '');
  const enabled = input.enabled === true;
  if (!Object.hasOwn(hosts, input.mode)) throw fiscalIssue('Selecione o ambiente fiscal.');
  if ((input.cnpj || key || enabled) && !cnpj) throw fiscalIssue('Confira o CNPJ do estabelecimento.');
  if ((enabled && !city) || city.length > 60 || ((municipality || enabled) && !/^52\d{5}$/.test(municipality))) {
    throw fiscalIssue('Informe o município e o código IBGE de 7 dígitos em Goiás.');
  }
  if ((regime || enabled) && !['1', '2', '3', '4'].includes(regime)) throw fiscalIssue('Informe o regime tributário.');
  if ((nature || enabled) && (nature.length < 2 || nature.length > 60)) throw fiscalIssue('Informe a natureza da operação.');
  if (key && !/^[\x21-\x39\x3B-\x7E]{8,200}$/.test(key)) throw fiscalIssue('Confira o token da Focus NFe.');
  const pdv = input.pdv === true;
  const delivery = input.delivery === true;
  const transport = fiscalCnpj(input.transport) || fiscalCpf(input.transport);
  const asaasAcquirer = fiscalCnpj(input.asaasAcquirer);
  const stonePixAcquirer = fiscalCnpj(input.stonePixAcquirer);
  const stoneCardAcquirer = fiscalCnpj(input.stoneCardAcquirer);
  const mercadoPixAcquirer = fiscalCnpj(input.mercadoPixAcquirer);
  const mercadoCardAcquirer = fiscalCnpj(input.mercadoCardAcquirer);
  if (input.mercadoPixAcquirer && !mercadoPixAcquirer || input.mercadoCardAcquirer && !mercadoCardAcquirer) {
    throw fiscalIssue('Confira os CNPJs fiscais das credenciadoras informadas pelo Mercado Pago.');
  }
  if ((input.transport || (delivery && enabled)) && !transport) throw fiscalIssue('Informe o CPF ou CNPJ válido do responsável pelo transporte.');
  if (input.asaasAcquirer && !asaasAcquirer) throw fiscalIssue('Confira o CNPJ da instituição que processa o Pix do delivery.');
  const rules = {};
  for (const product of products) {
    const source = Object.hasOwn(input.rules ?? {}, product.id) ? input.rules[product.id] : null;
    if (!source || !Object.values(source).some(Boolean)) continue;
    const rule = validateFiscalFields(source, fiscalProductFields, product.name, regime);
    if (Object.keys(rule).length) rules[product.id] = rule;
  }
  if (enabled) {
    if (provider === 'focus' && !key) throw fiscalIssue('Informe o token da Focus NFe.');
    if (provider === 'native' && !['1', '4'].includes(regime)) throw fiscalIssue('O emissor próprio aceita os perfis implementados do Simples Nacional e MEI.');
    if (!(pdv || delivery)) throw fiscalIssue('Selecione pelo menos um canal.');
    if (delivery && input.mode === 'production' && (!mercadoPixAcquirer || !mercadoCardAcquirer)) {
      throw fiscalIssue('Informe os CNPJs fiscais do Mercado Pago para Pix e cartão de crédito do delivery.');
    }
    if (pdv && !['17', '20'].includes(input.posPix)) throw fiscalIssue('Selecione o tipo de Pix para uso no balcão.');
    for (const product of products) {
      if (!product.active) continue;
      const missing = incompleteFiscalFields(Object.hasOwn(rules, product.id) ? rules[product.id] : null, regime);
      if (missing.length) throw fiscalIssue(`${product.name} · Complete ${missing.map(field => field.label).join(', ')}.`);
      if (provider === 'native' && !nativeTaxSupported(rules[product.id])) {
        throw fiscalIssue(`${product.name} · A tributação informada ainda não é atendida pelo emissor próprio.`);
      }
    }
  }
  return {
    cnpj, city, municipality, nature, key, mode: input.mode, regime, enabled, pdv, delivery, transport, asaasAcquirer,
    stonePixAcquirer: stonePixAcquirer || previous?.stonePixAcquirer, stoneCardAcquirer: stoneCardAcquirer || previous?.stoneCardAcquirer,
    mercadoPixAcquirer, mercadoCardAcquirer,
    transportMode: input.transportMode === '2' ? '2' : '0',
    posPix: input.posPix === '20' ? '20' : '17',
    nonIntegrated: input.nonIntegrated === true,
    rules,
    models: validateFiscalModels(input.models ?? previous?.models ?? [])
  };
}

async function focus(config, path, body, fetcher = fetch) {
  const response = await fetcher(new URL('/v2/nfce' + path, hosts[config.mode]), {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(8500),
    headers: { accept: 'application/json', authorization: 'Basic ' + Buffer.from(config.key + ':').toString('base64'),
      ...(body && { 'content-type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) })
  });
  const result = await response.json().catch(() => null);
  if (!result) throw failure(502, 'O emissor retornou uma resposta inválida.');
  return { status: response.status, result };
}

export async function verifyFiscalToken(config) {
  const { status } = await focus(config, '/CREMOOCONEXAO' + randomUUID().replaceAll('-', ''));
  if (status === 401 || status === 403) throw fiscalIssue('A Focus NFe recusou o token deste ambiente.');
  if (status !== 404) throw failure(502, 'Não foi possível validar a conexão com a Focus NFe.');
}

function paymentLines(order, config, paymentAuthorization) {
  const orderMethod = {
    'Dinheiro': '01', 'Cartão': order.channel === 'Delivery' ? '03' : '', 'Cartão de crédito': '03',
    'Cartão de débito': '04', 'Crédito Externo': '03', 'Débito Externo': '04',
    'PIX Externo': config.posPix, 'Pix': order.channel === 'Delivery' || order.pointPayment ? '17' : config.posPix
  };
  const lines = orderPayments(order);
  if (lines.reduce((sum, payment) => sum + payment.amount, 0) !== order.total) throw fiscalIssue('O total dos pagamentos diverge do pedido.');
  return lines.map(({ method, amount }) => {
    const code = Object.hasOwn(orderMethod, method) && orderMethod[method];
    if (!code || !Number.isSafeInteger(amount) || amount <= 0) throw fiscalIssue('Confira a forma e o valor do pagamento.');
    const electronic = code !== '01';
    if (electronic && config.mode === 'production' && !paymentAuthorization && (order.channel === 'Delivery' || !config.nonIntegrated)) {
      throw fiscalIssue('O pagamento eletrônico está sem código de autorização fiscal da operadora.');
    }
    return { forma_pagamento: code, valor_pagamento: cents(amount),
      ...(electronic && (paymentAuthorization ? { tipo_integracao: '1', ...paymentAuthorization } : { tipo_integracao: '2' })) };
  });
}

export function buildNfce(order, config, paymentAuthorization) {
  const delivery = order.channel === 'Delivery';
  const address = order.deliveryAddress;
  const cpf = fiscalCpf(order.fiscalCpf);
  if (delivery && (!cpf || address?.state !== 'GO' || !sameCity(address.city, config.city) || !address.postalCode || !order.contact?.name)) {
    throw fiscalIssue('Delivery precisa de CPF válido e endereço completo no município cadastrado.');
  }
  if (delivery && config.mode === 'production' && order.onlinePayment?.mode !== 'production') {
    throw fiscalIssue('O gateway não confirmou este pagamento em produção.');
  }
  if (order.total >= 1000000 && !cpf) throw fiscalIssue('Identifique o destinatário com CPF para este valor.');
  const gross = order.items.reduce((sum, item) => sum + item.qty * item.price, 0);
  if (!order.items.length || gross <= 0 || order.total !== gross - order.discount + order.fee || order.total <= 0) throw fiscalIssue('Confira os totais dos itens, desconto e frete.');
  let runningGross = 0;
  const items = order.items.map((item, index) => {
    const rule = Object.hasOwn(config.rules, item.id) && config.rules[item.id];
    if (incompleteFiscalFields(rule, config.regime).length) throw fiscalIssue(`Complete a tributação de ${item.name} em Configurações.`);
    const value = item.qty * item.price;
    const portion = amount => Math.floor((runningGross + value) * amount / gross) - Math.floor(runningGross * amount / gross);
    const discount = portion(order.discount);
    const fee = portion(order.fee);
    runningGross += value;
    return {
      ...rule, numero_item: index + 1, codigo_produto: String(item.id).slice(0, 60),
      descricao: config.mode === 'homologation' && index === 0
        ? 'NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL'
        : [item.name, ...(item.choices ?? [])].join(' · ').slice(0, 120),
      unidade_comercial: 'UN', unidade_tributavel: 'UN',
      ...(rule.codigo_barras_comercial && { codigo_barras_tributavel: rule.codigo_barras_comercial }),
      quantidade_comercial: item.qty, quantidade_tributavel: item.qty,
      valor_unitario_comercial: cents(item.price), valor_unitario_tributavel: cents(item.price),
      valor_bruto: cents(value), valor_desconto: cents(discount), valor_frete: cents(fee), inclui_no_total: '1'
    };
  });
  return {
    cnpj_emitente: config.cnpj, codigo_municipio_emitente: config.municipality, regime_tributario_emitente: config.regime,
    data_emissao: new Date().toISOString(), natureza_operacao: config.nature, tipo_documento: '1',
    finalidade_emissao: '1', consumidor_final: '1', local_destino: '1', presenca_comprador: delivery ? '4' : '1',
    modalidade_frete: delivery ? config.transportMode : '9',
    ...(cpf && { cpf_destinatario: cpf, indicador_inscricao_estadual_destinatario: '9' }),
    ...(delivery && {
      indicador_intermediario: '0', nome_destinatario: config.mode === 'homologation'
        ? 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL' : order.contact.name,
      logradouro_destinatario: address.street, numero_destinatario: address.number,
      ...(address.complement && { complemento_destinatario: address.complement }),
      bairro_destinatario: address.district, municipio_destinatario: address.city, codigo_municipio_destinatario: config.municipality,
      uf_destinatario: 'GO', cep_destinatario: address.postalCode.replace('-', ''),
      ...(config.transport.length === 11 ? { cpf_transportador: config.transport } : { cnpj_transportador: config.transport })
    }),
    valor_produtos: cents(gross), valor_desconto: cents(order.discount), valor_frete: cents(order.fee),
    valor_total: cents(order.total), items, formas_pagamento: paymentLines(order, config, paymentAuthorization)
  };
}

function documentLink(value, mode) {
  const url = typeof value === 'string' && URL.parse(value, hosts[mode]);
  return url?.origin === hosts[mode] ? url.href : undefined;
}

export async function submitNfce(order, config, reference, retry, fetcher = fetch, paymentAuthorization) {
  const current = await focus(config, '/' + reference + '?completa=1', undefined, fetcher);
  const rejected = current.result.status === 'erro_autorizacao';
  const response = current.status === 404 || (retry && rejected)
    ? await focus(config, '?ref=' + reference + '&completa=1', buildNfce(order, config, await paymentAuthorization?.()), fetcher)
    : current;
  const { result, status } = response;
  const code = String(result.status_sefaz ?? '');
  const key = /^NFe(\d{44})$|^(\d{44})$/.exec(result.chave_nfe ?? '')?.slice(1).find(Boolean);
  if (result.status === 'autorizado' && key && ['100', '150'].includes(code) && fiscalCnpj(result.cnpj_emitente) === config.cnpj) {
    return { status: 'authorized', document: { key, code, number: result.numero, series: result.serie,
      protocol: result.numero_protocolo, danfe: documentLink(result.caminho_danfe, config.mode),
      xml: documentLink(result.caminho_xml_nota_fiscal, config.mode) } };
  }
  if (['cancelado', 'denegado'].includes(result.status)) return { status: 'closed', document: { code, message: 'Documento encerrado no emissor.' } };
  if (status >= 500 || [409, 429].includes(status) || result.status === 'processando_autorizacao') {
    return { status: 'retry', document: { code, message: 'Aguardando confirmação do emissor.' } };
  }
  const message = typeof result.mensagem_sefaz === 'string' && result.mensagem_sefaz.slice(0, 250);
  return { status: 'blocked', document: { code, message: message || 'Confira o cadastro, as credenciais e o retorno na Focus NFe.' } };
}

const selectedChannel = (config, row) => row.channel === 'PDV' ? config.pdv : config.delivery;

async function asaasFiscalPayment(db, order, config) {
  if (order.onlinePayment?.provider === 'stone') return;
  if (config.mode !== 'production' || order.channel !== 'Delivery' || order.method !== 'Pix' || !config.asaasAcquirer) return;
  const [gateway, record] = await Promise.all([readGateway(db, 'config', 'asaas'), readGateway(db, 'delivery', order.onlinePayment.id)]);
  if (gateway?.mode !== 'production' || !gateway.key || !record?.checkoutId) return;
  const request = (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(5000) });
  const result = await asaas(gateway, '/payments?' + new URLSearchParams({ checkoutSession: record.checkoutId, limit: '10' }), null, request);
  const payment = result.data?.find(item => item.checkoutSession === record.checkoutId && item.billingType === 'PIX'
    && !item.deleted && ['CONFIRMED', 'RECEIVED'].includes(item.status) && Math.round(Number(item.value) * 100) === order.total);
  if (typeof payment?.pixTransaction !== 'string' || !/^[\da-f-]{36}$/i.test(payment.pixTransaction)) return;
  const transaction = await asaas(gateway, '/pix/transactions/' + payment.pixTransaction, null, request);
  if (!/^E[0-9A-Za-z]{31}$/.test(transaction.endToEndIdentifier ?? '')) return;
  return { cnpj_credenciadora: config.asaasAcquirer, numero_autorizacao: transaction.endToEndIdentifier };
}

async function fiscalPaymentAuthorization(db, order, config) {
  if (order.onlinePayment?.provider === mercadoGateway || order.pointPayment) {
    if (config.mode !== 'production') return;
    const point = order.pointPayment;
    const pix = order.method === 'Pix';
    const acquirer = pix ? config.mercadoPixAcquirer : config.mercadoCardAcquirer;
    if (!acquirer) throw fiscalIssue('Informe o CNPJ fiscal da credenciadora Mercado Pago para esta forma de pagamento.');
    const record = point ?? await readGateway(db, 'delivery', order.onlinePayment.id);
    let authorization = record?.authorization;
    const id = point?.remoteId ?? record?.checkoutId;
    if (!authorization && id) {
      const gateway = await mercadoConfig(db, point ? 'point' : 'online');
      if (record.account !== gateway.account) throw fiscalIssue('A conta atual diverge da conta que recebeu este pagamento.');
      const remote = await mpRequest(gateway.token, '/v1/orders/' + encodeURIComponent(id));
      authorization = mercadoPayment(remote, { id, reference: point ? mercadoReference('point', point.id) : record.reference,
        total: point?.amount ?? order.total, type: point ? 'point' : 'online', method: point?.methodType ?? onlineMethods[order.method] }).authorization;
    }
    if (!authorization) throw failure(503, 'O código de autorização fiscal ainda não está disponível no Mercado Pago.');
    return { cnpj_credenciadora: acquirer, numero_autorizacao: authorization };
  }
  if (order.onlinePayment?.provider !== 'stone') return asaasFiscalPayment(db, order, config);
  if (config.mode !== 'production' || order.channel !== 'Delivery') return;
  const acquirer = order.method === 'Pix' ? config.stonePixAcquirer : config.stoneCardAcquirer;
  if (!acquirer) throw fiscalIssue('Informe o CNPJ fiscal da credenciadora Stone para esta forma de pagamento.');
  const gateway = await readGateway(db, 'config', 'stone-checkout-production');
  if (!gateway?.key || gateway.mode !== 'production') throw fiscalIssue('Configure o checkout Stone de produção em Gateways.');
  const authorization = await stoneFiscalAuthorization(gateway, order, acquirer);
  if (!authorization) throw failure(503, 'A autorização fiscal do pagamento ainda não foi localizada na Stone.');
  return authorization;
}

export async function processFiscalOrder(db, orderId, { retry = false, config, state } = {}) {
  config ??= await fiscalConfig(db);
  if (!config?.enabled) return;
  const { data: row, error: readError } = await fiscalTable(db).select(fiscalColumns + ',issuer,lease_until').eq('order_id', String(orderId)).maybeSingle();
  if (readError) throw failure(503, 'A fila fiscal está indisponível.');
  if (!row || !selectedChannel(config, row) || Date.parse(row.confirmed_at) < Date.parse(config.startedAt)
    || row.environment && (row.environment !== config.mode || row.issuer !== config.cnpj)
    || row.environment && (row.document?.provider ?? 'focus') !== (config.provider ?? 'focus')
    || !(retry ? ['pending', 'retry', 'blocked'] : ['pending', 'retry']).includes(row.status)) return row;
  const activeState = state ?? (await loadShop(db)).data;
  const order = activeState.orders.find(item => String(item.id) === String(orderId));
  if (!order) return row;
  const leaseId = randomUUID();
  const now = new Date();
  const native = config.provider === 'native';
  const claim = fiscalTable(db).update({ lease_id: leaseId,
    lease_until: new Date(now.getTime() + 45000).toISOString(), environment: config.mode, issuer: config.cnpj,
    ...(native && { document: { ...row.document, provider: 'native' } }) })
    .eq('order_id', row.order_id).eq('status', row.status).lte('lease_until', now.toISOString());
  if (row.environment) claim.eq('environment', row.environment);
  else claim.is('environment', null);
  const { data: taken, error: claimError } = await claim.select('order_id').maybeSingle();
  if (claimError) throw failure(503, 'Não foi possível reservar a emissão fiscal.');
  if (!taken) return row;
  const reference = 'CREMOONFCE' + row.order_id;
  let outcome;
  try {
    outcome = native
      ? await submitNativeNfce(config, reference, buildNfce(order, config, await fiscalPaymentAuthorization(db, order, config)), retry)
      : await submitNfce(order, config, reference, retry, fetch, () => fiscalPaymentAuthorization(db, order, config));
  }
  catch (error) {
    outcome = error.status === 422 ? { status: 'blocked', document: { message: error.message } }
      : { status: 'retry', document: { message: 'Falha na comunicação com o emissor. A autorização será consultada novamente.' } };
  }
  if (native) outcome.document = { ...outcome.document, provider: 'native', reference };
  const { data: saved, error } = await fiscalTable(db).update({ ...outcome, lease_id: null,
    lease_until: outcome.status === 'retry' ? new Date(Date.now() + 30000).toISOString() : '-infinity' })
    .eq('order_id', row.order_id).eq('lease_id', leaseId).select(fiscalColumns).maybeSingle();
  if (error) throw failure(503, 'Não foi possível registrar o resultado fiscal.');
  if (saved?.status === 'authorized' && saved.channel === 'Delivery' && saved.environment === 'production') {
    await fiscalReceiptEmail(db, row.order_id, { invoice: saved, order }).catch(() => {});
  }
  if (saved) await notifyFiscalDocument(db, order);
  return saved;
}

export function scheduleFiscalOrder(db, orderId) {
  waitUntil(processFiscalOrder(db, orderId).catch(() => {}));
}

export async function retryFiscalQueue(db, onlyProvider, onlyMode) {
  const config = await fiscalConfig(db);
  if (!config?.enabled || (onlyProvider && config.provider !== onlyProvider) || (onlyMode && config.mode !== onlyMode)) return;
  const channels = [config.pdv && 'PDV', config.delivery && 'Delivery'].filter(Boolean);
  const providerFilter = config.provider === 'native' ? ',document->>provider.eq.native' : ',document->>provider.is.null';
  const { data: rows, error } = await fiscalTable(db).select('order_id')
    .in('channel', channels).in('status', ['pending', 'retry']).gte('confirmed_at', config.startedAt)
    .or('environment.is.null,and(environment.eq.' + config.mode + ',issuer.eq.' + config.cnpj + providerFilter + ')')
    .lte('lease_until', new Date().toISOString()).order('confirmed_at').limit(config.provider === 'native' ? 1 : 10);
  if (error) throw failure(503, 'Não foi possível consultar a fila fiscal.');
  if (!rows.length) return;
  const { data: state } = await loadShop(db);
  await Promise.allSettled(rows.map(row => processFiscalOrder(db, row.order_id, { config, state })));
}
