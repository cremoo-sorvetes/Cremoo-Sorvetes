import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { cloudRequest } from './cloud-client';
import { OptionPicker } from './option-picker';
import { ProviderLogo } from './provider-logo';
import { useShop, useShopResource } from './ui';
import { paidAddonProducts } from './paid-addons';

const FiscalCatalog = lazy(() => import('./fiscal-catalog').then(module => ({ default: module.FiscalCatalog })));
const loadNativeSettings = () => import('./native-fiscal-settings');
const NativeFiscalEvent = lazy(() => loadNativeSettings().then(module => ({ default: module.NativeFiscalEvent })));
const NativeFiscalFileLinks = lazy(() => loadNativeSettings().then(module => ({ default: module.NativeFiscalFileLinks })));
const NativeFiscalTools = lazy(() => loadNativeSettings().then(module => ({ default: module.NativeFiscalTools })));
const NativeFiscalArchive = lazy(() => loadNativeSettings().then(module => ({ default: module.NativeFiscalArchive })));
const CombinedFiscalPrint = lazy(() => import('./order-print').then(module => ({ default: module.CombinedFiscalPrint })));
const fiscalRequest = (body, order, provider) => {
  const query = new URLSearchParams();
  if (order) query.set('order', order);
  if (provider) query.set('provider', provider);
  return cloudRequest('/api/fiscal' + (query.size ? '?' + query : ''), body);
};
const defaults = {
  cnpj: '', city: '', municipality: '', nature: 'VENDA AO CONSUMIDOR', mode: 'homologation',
  regime: '', pdv: true, delivery: false, transport: '', transportMode: '0', posPix: '17', mercadoPixAcquirer: '', mercadoCardAcquirer: '',
  enabled: false, nonIntegrated: false, rules: {}, models: []
};
const options = entries => entries.map(([value, label]) => ({ value, label }));
const environmentOptions = options([['homologation', 'Homologação · testes'], ['production', 'Produção · notas reais']]);
const regimeOptions = options([['', 'Selecione o regime'], ['1', '1 · Simples Nacional'], ['2', '2 · Simples Nacional acima do sublimite'], ['3', '3 · Regime normal'], ['4', '4 · MEI']]);
const statusLabels = { pending: 'Na fila', retry: 'Aguardando consulta', blocked: 'Requer correção', authorized: 'Autorizada', closed: 'Encerrada no emissor' };

function DocumentLinks({ document }) {
  return <div className="row actions">
    {document?.danfe && <a className="button outline" href={document.danfe} target="_blank" rel="noreferrer">Abrir notinha (DANFE)</a>}
    {document?.xml && <a className="button outline" href={document.xml} target="_blank" rel="noreferrer">Abrir XML</a>}
  </div>;
}

export function FiscalInvoice({ order, staff = false }) {
  const { subscribeShopChanges } = useShop();
  const [invoice, setInvoice] = useState();
  const [readError, setReadError] = useState(false);
  const [sending, setSending] = useState(false);
  const [mailError, setMailError] = useState('');
  const anchor = useRef(null);
  const eligible = staff || order.channel === 'PDV' || order.onlinePayment?.state === 'paid';
  useEffect(() => {
    if (!eligible) return;
    let active = true;
    let visible = !globalThis.IntersectionObserver;
    let busy = false;
    let settled = false;
    let pending = false;
    async function read() {
      if (!visible || busy || settled || document.hidden) return;
      busy = true;
      try {
        const result = await fiscalRequest(undefined, order.id);
        if (active) {
          setInvoice(result.invoice);
          setReadError(false);
          settled = (['authorized', 'closed'].includes(result.invoice?.status) && !['pending', 'retry'].includes(result.invoice?.email?.status)) ||
            (!result.invoice && (order.status === 'Cancelado' || Date.now() - Date.parse(order.created) > 86400000));
        }
      } catch { if (active) setReadError(true); }
      finally {
        busy = false;
        if (active && pending) { pending = false; settled = false; void read(); }
      }
    }
    const observer = globalThis.IntersectionObserver && new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      if (visible) void read();
    }, { rootMargin: '120px' });
    if (observer && anchor.current) observer.observe(anchor.current);
    else void read();
    const timer = window.setInterval(read, staff && order.channel === 'PDV' ? 4_000 : 30_000);
    const unsubscribe = subscribeShopChanges('fiscal-documents', () => {
      if (busy) { pending = true; return; }
      settled = false;
      void read();
    });
    return () => { active = false; unsubscribe(); observer?.disconnect(); window.clearInterval(timer); };
  }, [order.id, order.created, order.channel, order.status, eligible, staff, subscribeShopChanges]);
  async function sendReceipt() {
    if (sending) return;
    setSending(true);
    setMailError('');
    try {
      const { email } = await fiscalRequest({ action: 'send-receipt', orderId: String(order.id) });
      if (email) setInvoice(current => ({ ...current, email }));
    } catch (failure) { setMailError(failure.message); }
    finally { setSending(false); }
  }

  if (!eligible) return null;
  const salePrint = staff && order.channel === 'PDV';
  const mail = invoice?.email;
  return <div ref={anchor}>{invoice ? <section className="fiscal-invoice">
    <strong>Nota fiscal{staff && invoice.environment === 'homologation' ? ' · Homologação' : ''}</strong>
    <p>{statusLabels[invoice.status]}{invoice.document?.number ? ' · Nº ' + invoice.document.number : ''}</p>
    {staff && invoice.document?.message && <p>{invoice.document.message}</p>}
    {invoice.status === 'authorized' && (invoice.document?.provider === 'native'
      ? <Suspense>{staff && <CombinedFiscalPrint orderId={order.id} order={salePrint ? order : undefined} />}<NativeFiscalFileLinks orderId={order.id} /></Suspense>
      : <><DocumentLinks document={invoice.document} />{staff && invoice.document?.danfe &&
        <Suspense><CombinedFiscalPrint orderId={order.id} order={salePrint ? order : undefined} /></Suspense>}</>)}
    {staff && invoice.status === 'closed' && invoice.document?.provider === 'native' && invoice.document.protocol &&
      <Suspense><NativeFiscalFileLinks orderId={order.id} xmlOnly /></Suspense>}
    {staff && mail && <div>
      <p role="status">{{ pending: 'Nota na fila de e-mail', retry: 'Envio por e-mail pendente', review: 'Envio por e-mail requer conferência', sent: 'Nota encaminhada por e-mail' }[mail.status]}</p>
      {mail.message && <small>{mail.message}</small>}
      {mail.status === 'retry' && <button type="button" className="button outline" disabled={sending} onClick={sendReceipt}>
        {sending ? 'Enviando…' : 'Tentar envio da nota'}</button>}
      {mailError && <p className="error" role="alert">{mailError}</p>}
    </div>}
  </section> : staff && <p className="muted" role="status">{readError ? 'Não foi possível consultar a nota fiscal. A consulta será repetida.'
    : invoice === undefined ? 'Consultando a nota fiscal…' : 'Nenhuma nota fiscal disponível para este pedido.'}</p>}</div>;
}

export function FiscalSettings() {
  const { data } = useShop();
  const [config, setConfig] = useState(null);
  const [saved, setSaved] = useState(null);
  const [rows, setRows] = useState([]);
  const [storageReady, setStorageReady] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState(defaults.mode);
  const [provider, setProvider] = useState('focus');
  const [activeProvider, setActiveProvider] = useState('focus');
  const [nativeConfigured, setNativeConfigured] = useState({});
  const [event, setEvent] = useState(null);
  const edited = useRef(false);
  const initialized = useRef(false);
  const native = provider === 'native';
  const nativeReady = Boolean(nativeConfigured?.[mode]);
  const running = saved?.enabled && activeProvider === provider;
  const confirmProduction = native && mode === 'production' && config?.enabled
    && (!running || saved.mode !== mode || config.cnpj.replace(/[.\/\s-]/g, '') !== saved.cnpj);
  function set(name, value) {
    edited.current = true;
    setConfig(current => ({ ...current, [name]: value }));
  }

  async function load(initial = false, selected = provider, active = () => true, synchronize = false) {
    const result = await fiscalRequest(undefined, undefined, selected);
    if (!active()) return;
    setRows(result.rows);
    setStorageReady(result.storageReady);
    setActiveProvider(result.activeProvider);
    setNativeConfigured(result.nativeConfigured);
    if (initial || synchronize) {
      initialized.current = true;
      setProvider(selected || result.activeProvider || 'focus');
      setSaved(result.settings);
      if (initial || !edited.current) {
        edited.current = false;
        setConfig({ ...defaults, ...result.settings });
        setMode(result.settings?.mode ?? defaults.mode);
      }
    }
  }

  useShopResource('fiscal-settings fiscal-documents', async active => {
    try { await load(!initialized.current, initialized.current ? provider : '', active, true); }
    catch (failure) { if (active() && !initialized.current) setError(failure.message); }
  }, !busy);
  async function run(action, work) {
    setBusy(action);
    setError('');
    setNotice('');
    try { await work(); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(''); }
  }
  const tokenSaved = saved?.hasKey && mode === saved.mode && config?.cnpj.replace(/[.\/\s-]/g, '').toUpperCase() === saved.cnpj;

  return <section className="panel settings fiscal-settings" aria-labelledby="fiscal-title">
    <OptionPicker className="fiscal-provider-picker" label="Emissor fiscal" value={provider} options={options([['focus', 'Focus NFe'], ['native', 'Emissor próprio']])}
      onChange={selected => {
        if (selected === provider || busy) return;
        setProvider(selected);
        setSaved(null);
        setConfig(null);
        void run('load', () => load(true, selected));
      }} />
    <div className="fiscal-overview">
      <div className="row between settings-card-heading"><h2 id="fiscal-title">{native ? 'Emissor próprio · SEFAZ GO' : <ProviderLogo provider="focus" />}</h2>
        <span className={running ? 'badge good' : 'badge'}>{running ? (saved.mode === 'production' ? 'Produção ativa' : 'Homologação ativa') : 'Emissão desativada'}</span>
      </div>
      <p className="muted">Emissor selecionado para novas vendas: {activeProvider === 'native' ? 'Emissor próprio' : 'Focus NFe'}.</p>
      <p className="muted">Emissão fiscal pela SEFAZ GO. NFC-e modelo 65 para vendas no balcão e entregas no município cadastrado.</p>
    </div>
    {native ? <p className="notice">{mode === 'production'
      ? 'Produção emite notas fiscais reais. Para ativar, autorize uma NFC-e pelo emissor próprio em homologação e valide a conexão de produção com a SEFAZ.'
      : 'Use a homologação em uma loja de testes para validar o certificado, a tributação e os documentos fiscais.'}</p> : <details>
      <summary>Como configurar e testar</summary>
      <ol>
        <li>Credencie o estabelecimento na SEFAZ de Goiás. Na Focus NFe, cadastre o CNPJ, a Inscrição Estadual, o certificado digital A1, sua senha e o CSC com seu identificador para cada ambiente.</li>
        <li>Selecione Homologação e copie a chave desse ambiente da Focus NFe para o campo Token. Informe CNPJ, município, código IBGE, regime e natureza da operação conforme o cadastro fiscal.</li>
        <li>Cadastre um modelo fiscal com os dados que se repetem. Em Dados fiscais dos produtos, selecione os itens com a mesma tributação e aplique o modelo. Complete o NCM e os demais dados que variarem em cada item, conforme a contabilidade, e salve. Para o delivery, confirme o uso de NFC-e e informe os dados de transporte.</li>
        <li>Ative em Homologação, faça uma venda de teste no canal habilitado e confira a autorização e o DANFE no histórico abaixo. Para testar o delivery, valide o gateway em uma instalação de testes.</li>
        <li>Após a validação, troque para Produção, informe o token de produção e habilite os canais desejados. A emissão automática vale para novas vendas confirmadas a partir da ativação.</li>
      </ol>
      <p><a href="https://goias.gov.br/economia/consultas-e-servicos-2/" target="_blank" rel="noreferrer">Credenciamento e CSC em Goiás</a> · <a href="https://doc.focusnfe.com.br/docs/nfce-requisitos-de-credenciamento" target="_blank" rel="noreferrer">Configuração da Focus NFe</a></p>
    </details>}
    {!storageReady && <p className="notice">A fila fiscal ainda precisa da migração no Supabase. Você já pode salvar os dados do emitente.</p>}
    {config && <form className="fiscal-form" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      void run('save', async () => {
        const result = await fiscalRequest({
          ...config, action: 'settings', mode, key: fields.get('token'),
          confirmProduction: fields.get('confirm-production') === 'on'
        }, undefined, provider);
        setSaved(result.settings);
        edited.current = false;
        setConfig({ ...defaults, ...result.settings });
        if (form.elements.namedItem('token')) form.elements.namedItem('token').value = '';
        setNotice('Configuração fiscal salva.');
        await load();
      });
    }}>
      <fieldset><legend>Emitente e conexão</legend>
        <div className="form-grid settings-field-grid">
          <OptionPicker label="Ambiente" value={mode} options={environmentOptions} onChange={value => {
            if (busy || value === mode) return;
            setMode(value);
            setError('');
            setNotice('');
            set('enabled', value === saved?.mode && Boolean(saved.enabled));
          }} />
          {!native && <label>Token da Focus NFe<input type="password" name="token" maxLength={200} autoComplete="new-password"
            placeholder={tokenSaved ? 'Token salvo' : 'Token do ambiente selecionado'} />
            <small>Use a chave da API do ambiente escolhido. O token salvo fica oculto.</small>
          </label>}
          <label>CNPJ<input value={config.cnpj} onChange={event => set('cnpj', event.target.value)} maxLength={18} required={config.enabled} />
            <small>CNPJ do estabelecimento cadastrado no emissor selecionado.</small>
          </label>
          <OptionPicker label="Regime tributário (CRT)" value={config.regime} options={regimeOptions} onChange={value => set('regime', value)} />
          <label>Município em Goiás<input value={config.city} onChange={event => set('city', event.target.value)} maxLength={60} required={config.enabled} />
            <small>Nome conforme o cadastro do estabelecimento.</small>
          </label>
          <label>Código IBGE do município<input inputMode="numeric" pattern="52[0-9]{5}" maxLength={7} value={config.municipality}
            onChange={event => set('municipality', event.target.value)} required={config.enabled} /><small>Código de sete dígitos, começando com 52.</small>
          </label>
          <label>Natureza da operação<input value={config.nature} onChange={event => set('nature', event.target.value)} maxLength={60} required={config.enabled} />
            <small>Descrição da operação fiscal fornecida pela contabilidade.</small>
          </label>
        </div>
      </fieldset>
      <fieldset><legend>Canais e pagamentos</legend>
        <label className="pos-split-option"><input type="checkbox" checked={config.pdv} onChange={event => set('pdv', event.target.checked)} /> Emitir no PDV</label>
        <label className="pos-split-option"><input type="checkbox" checked={config.delivery} onChange={event => set('delivery', event.target.checked)} /> Emitir no delivery local</label>
        {config.delivery && <div className="form-grid settings-field-grid">
          <label>CPF ou CNPJ do transportador<input value={config.transport} onChange={event => set('transport', event.target.value)} maxLength={18} required={config.enabled} />
            <small>Documento do responsável fiscal pelo transporte. Use um cadastro compartilhado apenas quando representar a operação real.</small>
          </label>
          <OptionPicker label="Modalidade de frete" value={config.transportMode} onChange={value => set('transportMode', value)}
            options={options([['0', 'Por conta do remetente'], ['2', 'Por conta de terceiros']])} />
        </div>}
        {(config.pdv || config.delivery) && <div className="form-grid settings-field-grid">
          <label>CNPJ da credenciadora Mercado Pago · Pix<input value={config.mercadoPixAcquirer ?? ''} onChange={event => set('mercadoPixAcquirer', event.target.value)} maxLength={18}
            required={config.enabled && config.delivery && mode === 'production'} />
            <small>Use o CNPJ fiscal informado pelo Mercado Pago para o Pix.</small>
          </label>
          <label>CNPJ da credenciadora Mercado Pago · Cartão<input value={config.mercadoCardAcquirer ?? ''} onChange={event => set('mercadoCardAcquirer', event.target.value)} maxLength={18}
            required={config.enabled && config.delivery && mode === 'production'} />
            <small>Use o CNPJ fiscal informado pelo Mercado Pago para o cartão.</small>
          </label>
        </div>}
        {config.pdv && <OptionPicker label="Pix no balcão" value={config.posPix} onChange={value => set('posPix', value)}
          options={options([['17', 'Dinâmico · gerado por venda'], ['20', 'Estático · chave ou QR fixo']])} />}
        {config.pdv && <><label className="pos-split-option"><input type="checkbox" checked={config.nonIntegrated} onChange={event => set('nonIntegrated', event.target.checked)} /> Permitir pagamentos externos no PDV</label>
          <small>Permite emitir para Pix e cartão sem integração no balcão, quando aplicável ao seu enquadramento. Confirme essa condição com a contabilidade.</small></>}
      </fieldset>
      <Suspense fallback={<p role="status">Carregando dados fiscais dos produtos…</p>}>
        <FiscalCatalog models={config.models} products={[...data.products, ...paidAddonProducts(data)]} rules={config.rules} regime={config.regime} change={set} />
      </Suspense>
      <label className="pos-split-option"><input type="checkbox" checked={config.enabled} disabled={!storageReady || native && !nativeReady && !config.enabled}
        onChange={event => set('enabled', event.target.checked)} /> Ativar emissão automática no ambiente selecionado</label>
      {confirmProduction && <label className="pos-split-option"><input type="checkbox" name="confirm-production" required /> Confirmo a emissão de notas fiscais reais nas próximas vendas</label>}
      <button className="button primary" disabled={Boolean(busy)}>{busy === 'save' ? 'Salvando…' : 'Salvar configuração fiscal'}</button>
    </form>}
    {native && <Suspense>
      <NativeFiscalTools key={mode} mode={mode} configured={nativeReady} report={(message, error = false) => {
        setNotice(error ? '' : message);
        setError(error ? message : '');
      }} />
      {nativeReady && <button type="button" className="button outline" onClick={() => setEvent({ mode })}>Inutilizar numeração</button>}
      {nativeReady && <NativeFiscalArchive key={'archive-' + mode} mode={mode} />}
    </Suspense>}
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {storageReady && <section className="fiscal-history" aria-labelledby="fiscal-history">
      <div className="row between settings-card-heading"><h3 id="fiscal-history">Emissões recentes</h3>
        <button className="button outline" type="button" onClick={() => run('reload', () => load())} disabled={Boolean(busy)}>Atualizar lista</button>
      </div>
      {!rows.length && <p className="muted">Nenhuma emissão fiscal neste histórico.</p>}
      <ul className="plain-list">{rows.map(row => <li key={row.order_id} className="partner-block">
        <div className="row between"><strong>Pedido #{row.order_id} · {row.channel}</strong><span className="badge">{statusLabels[row.status]}</span></div>
        <small>{row.environment === 'homologation' ? 'Homologação' : row.environment === 'production' ? 'Produção' : 'Aguardando envio'}</small>
        {row.document?.message && <p>{row.document.code ? row.document.code + ' · ' : ''}{row.document.message}</p>}
        {row.status === 'authorized' && (row.document?.provider === 'native' ? <>
          <Suspense><NativeFiscalFileLinks orderId={row.order_id} /></Suspense>
          <button type="button" className="button outline" onClick={() => setEvent({ orderId: row.order_id, mode: row.environment })}>Cancelar NFC-e</button>
        </> : <DocumentLinks document={row.document} />)}
        {row.status === 'closed' && row.document?.provider === 'native' && row.document.protocol
          && <Suspense><NativeFiscalFileLinks orderId={row.order_id} xmlOnly /></Suspense>}
        {running && (!row.environment || (row.environment === saved.mode && (row.document?.provider ?? 'focus') === provider))
          && ['pending', 'retry', 'blocked'].includes(row.status) && <button className="button outline" type="button" disabled={Boolean(busy)}
          onClick={() => run(row.order_id, async () => {
            const result = await fiscalRequest({ action: 'retry', orderId: row.order_id });
            setNotice(result.invoice?.status === 'authorized' ? 'Nota fiscal autorizada.' : 'Consulte o status atualizado do pedido.');
            await load();
          })}>{busy === row.order_id ? 'Consultando…' : 'Consultar ou tentar novamente'}</button>}
      </li>)}</ul>
    </section>}
    {event && <Suspense><NativeFiscalEvent close={() => setEvent(null)} orderId={event.orderId} mode={event.mode} saved={() => load()} /></Suspense>}
  </section>;
}
