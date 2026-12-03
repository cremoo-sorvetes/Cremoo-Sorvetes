import React, { useEffect, useState } from 'react';
import { cloudRequest } from './cloud-client';
import { fiscalProductFields } from './fiscal-fields';
import { OptionPicker } from './option-picker';
import { useShop } from './ui';

const fiscalRequest = (body, order) => cloudRequest('/api/fiscal' + (order ? '?order=' + encodeURIComponent(order) : ''), body);
const defaults = {
  cnpj: '', city: '', municipality: '', nature: 'VENDA AO CONSUMIDOR', mode: 'homologation',
  regime: '', pdv: true, delivery: false, transport: '', transportMode: '0', posPix: '17', asaasAcquirer: '',
  enabled: false, nonIntegrated: false, rules: {}
};
const options = entries => entries.map(([value, label]) => ({ value, label }));
const environmentOptions = options([['homologation', 'Homologação · testes'], ['production', 'Produção · notas reais']]);
const regimeOptions = options([['', 'Selecione o regime'], ['1', '1 · Simples Nacional'], ['2', '2 · Simples Nacional acima do sublimite'], ['3', '3 · Regime normal'], ['4', '4 · MEI']]);
const statusLabels = { pending: 'Na fila', retry: 'Aguardando consulta', blocked: 'Requer correção', authorized: 'Autorizada', closed: 'Encerrada no emissor' };

function DocumentLinks({ document }) {
  return <div className="row actions">
    {document?.danfe && <a className="button outline" href={document.danfe} target="_blank" rel="noreferrer">Abrir DANFE</a>}
    {document?.xml && <a className="button outline" href={document.xml} target="_blank" rel="noreferrer">Abrir XML</a>}
  </div>;
}

export function FiscalInvoice({ order, staff = false }) {
  const [invoice, setInvoice] = useState(null);
  useEffect(() => {
    let active = true;
    async function read() {
      try {
        const result = await fiscalRequest(undefined, order.id);
        if (active) setInvoice(result.invoice);
      } catch {}
    }
    if (order.channel === 'PDV' || order.onlinePayment?.state === 'paid') {
      void read();
      const timer = window.setInterval(read, 12000);
      return () => { active = false; window.clearInterval(timer); };
    }
  }, [order.id, order.channel, order.onlinePayment?.state]);
  if (!invoice) return null;
  return <section className="fiscal-invoice">
    <strong>Nota fiscal{staff && invoice.environment === 'homologation' ? ' · Homologação' : ''}</strong>
    <p>{statusLabels[invoice.status]}{invoice.document?.number ? ' · Nº ' + invoice.document.number : ''}</p>
    {staff && invoice.document?.message && <p>{invoice.document.message}</p>}
    <DocumentLinks document={invoice.document} />
  </section>;
}

export function FiscalSettings() {
  const { data } = useShop();
  const [config, setConfig] = useState(null);
  const [saved, setSaved] = useState(null);
  const [rows, setRows] = useState([]);
  const [storageReady, setStorageReady] = useState(true);
  const [productId, setProductId] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState(defaults.mode);
  const set = (name, value) => setConfig(current => ({ ...current, [name]: value }));
  const products = data.products.map(product => ({ value: product.id, label: product.name }));
  const currentRule = config?.rules[productId] ?? {};

  async function load(initial = false) {
    const result = await fiscalRequest();
    setRows(result.rows);
    setStorageReady(result.storageReady);
    if (initial) {
      setSaved(result.settings);
      setConfig({ ...defaults, ...result.settings });
      setMode(result.settings?.mode ?? defaults.mode);
    }
  }

  useEffect(() => { load(true).catch(failure => setError(failure.message)); }, []);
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
    <div className="row between"><h2 id="fiscal-title">Emissão fiscal · SEFAZ GO</h2>
      <span className={saved?.enabled ? 'badge good' : 'badge'}>{saved?.enabled ? (saved.mode === 'production' ? 'Produção ativa' : 'Homologação ativa') : 'Emissão desativada'}</span>
    </div>
    <p className="muted">NFC-e modelo 65 para vendas no balcão e entregas no município cadastrado. Integração pela Focus NFe.</p>
    <details>
      <summary>Como configurar e testar</summary>
      <ol>
        <li>Credencie o estabelecimento na SEFAZ de Goiás. Na Focus NFe, cadastre o CNPJ, a Inscrição Estadual, o certificado digital A1, sua senha e o CSC com seu identificador para cada ambiente.</li>
        <li>Selecione Homologação e copie a chave desse ambiente da Focus NFe para o campo Token. Informe CNPJ, município, código IBGE, regime e natureza da operação conforme o cadastro fiscal.</li>
        <li>Preencha os dados fiscais de cada produto com a contabilidade. No delivery, confirme com ela que a operação usa NFC-e e informe a modalidade e o responsável pelo transporte.</li>
        <li>Ative em Homologação, faça uma venda de teste no canal habilitado e confira a autorização e o DANFE no histórico abaixo. Para testar o delivery, use o Asaas em sandbox.</li>
        <li>Após a validação, troque para Produção, informe o token de produção e habilite os canais desejados. A emissão automática vale para novas vendas confirmadas a partir da ativação.</li>
      </ol>
      <p><a href="https://goias.gov.br/economia/consultas-e-servicos-2/" target="_blank" rel="noreferrer">Credenciamento e CSC em Goiás</a> · <a href="https://doc.focusnfe.com.br/docs/nfce-requisitos-de-credenciamento" target="_blank" rel="noreferrer">Configuração da Focus NFe</a></p>
    </details>
    {!storageReady && <p className="notice">A fila fiscal ainda precisa da migração no Supabase. Você já pode salvar os dados do emitente.</p>}
    {config && <form onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      void run('save', async () => {
        const result = await fiscalRequest({ ...config, action: 'settings', mode, key: fields.get('token') });
        setSaved(result.settings);
        setConfig({ ...defaults, ...result.settings });
        form.elements.namedItem('token').value = '';
        setNotice('Configuração fiscal salva.');
        await load();
      });
    }}>
      <fieldset><legend>Emitente e conexão</legend>
        <div className="form-grid">
          <OptionPicker label="Ambiente" value={mode} options={environmentOptions} onChange={value => {
            setMode(value);
            if (value !== saved?.mode) set('enabled', false);
          }} />
          <label>Token da Focus NFe<input type="password" name="token" maxLength={200} autoComplete="new-password"
            placeholder={tokenSaved ? 'Token salvo' : 'Token do ambiente selecionado'} />
            <small>Use a chave da API do ambiente escolhido. O token salvo fica oculto.</small>
          </label>
          <label>CNPJ<input value={config.cnpj} onChange={event => set('cnpj', event.target.value)} maxLength={18} required />
            <small>CNPJ do estabelecimento configurado na Focus NFe.</small>
          </label>
          <OptionPicker label="Regime tributário (CRT)" value={config.regime} options={regimeOptions} onChange={value => set('regime', value)} />
          <label>Município em Goiás<input value={config.city} onChange={event => set('city', event.target.value)} maxLength={60} required />
            <small>Nome conforme o cadastro do estabelecimento.</small>
          </label>
          <label>Código IBGE do município<input inputMode="numeric" pattern="52[0-9]{5}" maxLength={7} value={config.municipality}
            onChange={event => set('municipality', event.target.value)} required /><small>Código de sete dígitos, começando com 52.</small>
          </label>
          <label>Natureza da operação<input value={config.nature} onChange={event => set('nature', event.target.value)} maxLength={60} required />
            <small>Descrição da operação fiscal fornecida pela contabilidade.</small>
          </label>
        </div>
      </fieldset>
      <fieldset><legend>Canais e pagamentos</legend>
        <label className="pos-split-option"><input type="checkbox" checked={config.pdv} onChange={event => set('pdv', event.target.checked)} /> Emitir no PDV</label>
        <label className="pos-split-option"><input type="checkbox" checked={config.delivery} onChange={event => set('delivery', event.target.checked)} /> Emitir no delivery local</label>
        {config.delivery && <div className="form-grid">
          <label>CPF ou CNPJ do transportador<input value={config.transport} onChange={event => set('transport', event.target.value)} maxLength={18} required />
            <small>Documento do responsável fiscal pelo transporte. Use um cadastro compartilhado apenas quando representar a operação real.</small>
          </label>
          <OptionPicker label="Modalidade de frete" value={config.transportMode} onChange={value => set('transportMode', value)}
            options={options([['0', 'Por conta do remetente'], ['2', 'Por conta de terceiros']])} />
          <label>CNPJ da instituição do Pix (Asaas)<input value={config.asaasAcquirer} onChange={event => set('asaasAcquirer', event.target.value)} maxLength={18} />
            <small>Confirme com o Asaas o CNPJ a informar na NFC-e. O sistema consulta o identificador da transação para vincular o Pix à nota.</small>
          </label>
          {mode === 'production' && <p className="notice">O cartão do checkout Asaas ainda exige um retorno da operadora com os dados fiscais da autorização.</p>}
        </div>}
        {config.pdv && <OptionPicker label="Pix no balcão" value={config.posPix} onChange={value => set('posPix', value)}
          options={options([['17', 'Dinâmico · gerado por venda'], ['20', 'Estático · chave ou QR fixo']])} />}
        {config.pdv && <><label className="pos-split-option"><input type="checkbox" checked={config.nonIntegrated} onChange={event => set('nonIntegrated', event.target.checked)} /> Permitir pagamentos externos no PDV</label>
          <small>Permite emitir para Pix e cartão sem integração no balcão, quando aplicável ao seu enquadramento. Confirme essa condição com a contabilidade.</small></>}
      </fieldset>
      <fieldset><legend>Tributação por produto</legend>
        {products.length ? <OptionPicker label="Produto do cardápio" value={productId} onChange={setProductId}
          options={[{ value: '', label: 'Selecione o produto' }, ...products.map(product => ({
            ...product, label: product.label + (config.rules[product.value]?.codigo_ncm ? ' · preenchido' : '')
          }))]} /> : <p className="muted">Cadastre produtos no cardápio para informar os códigos fiscais aqui.</p>}
        {productId && <div className="form-grid">{fiscalProductFields.map(field => <label key={field.name}>{field.label}
          <input value={currentRule[field.name] ?? ''} pattern={field.pattern} inputMode={field.name === 'codigo_beneficio_fiscal' ? 'text' : 'numeric'}
            onChange={event => set('rules', { ...config.rules, [productId]: { ...currentRule, [field.name]: event.target.value } })} />
          <small>{field.help}</small>
        </label>)}</div>}
      </fieldset>
      <label className="pos-split-option"><input type="checkbox" checked={config.enabled} disabled={!storageReady}
        onChange={event => set('enabled', event.target.checked)} /> Ativar emissão automática no ambiente selecionado</label>
      <button className="button primary" disabled={Boolean(busy)}>{busy === 'save' ? 'Salvando…' : 'Salvar configuração fiscal'}</button>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {storageReady && <section aria-labelledby="fiscal-history">
      <div className="row between"><h3 id="fiscal-history">Emissões recentes</h3>
        <button className="button outline" type="button" onClick={() => run('reload', () => load())} disabled={Boolean(busy)}>Atualizar lista</button>
      </div>
      {!rows.length && <p className="muted">Nenhuma emissão fiscal neste histórico.</p>}
      <ul className="plain-list">{rows.map(row => <li key={row.order_id} className="partner-block">
        <div className="row between"><strong>Pedido #{row.order_id} · {row.channel}</strong><span className="badge">{statusLabels[row.status]}</span></div>
        <small>{row.environment === 'homologation' ? 'Homologação' : row.environment === 'production' ? 'Produção' : 'Aguardando envio'}</small>
        {row.document?.message && <p>{row.document.code ? row.document.code + ' · ' : ''}{row.document.message}</p>}
        {row.status === 'authorized' && <DocumentLinks document={row.document} />}
        {saved?.enabled && (!row.environment || row.environment === saved.mode) && ['pending', 'retry', 'blocked'].includes(row.status) && <button className="button outline" type="button" disabled={Boolean(busy)}
          onClick={() => run(row.order_id, async () => {
            const result = await fiscalRequest({ action: 'retry', orderId: row.order_id });
            setNotice(result.invoice?.status === 'authorized' ? 'Nota fiscal autorizada.' : 'Consulte o status atualizado do pedido.');
            await load();
          })}>{busy === row.order_id ? 'Consultando…' : 'Consultar ou tentar novamente'}</button>}
      </li>)}</ul>
    </section>}
  </section>;
}
