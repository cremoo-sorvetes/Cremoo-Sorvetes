import React, { useState } from 'react';
import signup from '../supabase/templates/signup.html?raw';
import recovery from '../supabase/templates/recovery.html?raw';
import { campaigns, marketingEmail } from '../server/marketing.js';
import { cloudRequest } from './cloud-client';
import { OptionPicker } from './option-picker';
import { useShop, useShopResource } from './ui';
import { CampaignControls, CouponControls } from './campaign-controls';

const endpoint = '/api/integrations?provider=marketing';
const authTemplates = [
  { id: 'signup', label: 'Confirmação de cadastro', subject: 'Seu código de cadastro MooBerry', html: signup },
  { id: 'recovery', label: 'Recuperação de senha', subject: 'Seu código de recuperação MooBerry', html: recovery }
];

export function MarketingSettings() {
  const { data } = useShop();
  const [templates, setTemplates] = useState(() => {
    const origin = document.querySelector('meta[property="og:url"]')?.content || location.origin;
    return Object.keys(campaigns).map(id => marketingEmail(id, { origin }));
  });
  const [selected, setSelected] = useState('signup');
  const [customerId, setCustomerId] = useState('');
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState(null);
  const [configuration, setConfiguration] = useState(null);
  const [lastRun, setLastRun] = useState(null);
  const [mobile, setMobile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useShopResource('marketing', async active => {
    try {
      const result = await cloudRequest(endpoint);
      if (!active()) return;
      setTemplates(result.templates);
      setConfiguration(result.config);
      setLastRun(result.lastRun);
    } catch (failure) { if (active() && !configuration) setError(failure.message); }
  });

  const available = [...authTemplates, ...templates];
  const current = preview?.email ?? available.find(item => item.id === selected);
  const auth = authTemplates.some(item => item.id === selected);
  const html = current?.html.replaceAll('{{ .SiteURL }}', location.origin).replaceAll('{{ .Token }}', '••••••')
    .replace(/src="https?:\/\/[^/"\s]+\/art\//g, 'src="' + location.origin + '/art/');
  const filter = query.trim().toLocaleLowerCase('pt-BR');
  const matches = data.customers.filter(item => item.id === customerId || !filter
    || item.name.toLocaleLowerCase('pt-BR').includes(filter) || item.code?.includes(filter));
  const visibleCustomers = matches.filter(item => item.id === customerId)
    .concat(matches.filter(item => item.id !== customerId).slice(0, 29));
  async function personalize(recommend) {
    setBusy(true);
    setError('');
    try {
      const result = await cloudRequest(endpoint, { customerId, template: recommend ? undefined : selected });
      setSelected(result.email.id);
      setPreview(result);
    } catch (failure) { setPreview(null); setError(failure.message); }
    finally { setBusy(false); }
  }
  function download() {
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([current.html], { type: 'text/html;charset=utf-8' }));
    link.href = url;
    link.download = 'mooberry-' + current.id + '.html';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <>
  {configuration && <CampaignControls settings={configuration} lastRun={lastRun} onSaved={setConfiguration} />}
  <CouponControls />
  <section className="panel settings marketing-settings" aria-labelledby="marketing-templates">
    <h2 id="marketing-templates">Modelos de e-mail</h2>
    <div className="form-grid">
      <OptionPicker label="Modelo" value={selected} options={available.map(item => ({ value: item.id, label: item.label }))}
        onChange={value => { if (!busy) { setSelected(value); setPreview(null); setError(''); } }} />
      <label>Buscar cliente por nome ou ID<input value={query} onChange={event => setQuery(event.target.value)} disabled={busy} /></label>
      <OptionPicker label="Cliente para personalizar" value={customerId} options={[
        { value: '', label: 'Selecione o cliente' }, ...visibleCustomers.map(item => ({ value: item.id, label: item.name + (item.code ? ' · ' + item.code : '') }))
      ]} onChange={value => {
        if (busy) return;
        setCustomerId(value);
        setPreview(null);
        setError('');
      }} />
    </div>
    <div className="row actions">
      <button className="button outline" type="button" disabled={busy || !customerId || auth} onClick={() => personalize(false)}>Personalizar modelo</button>
      <button className="button primary" type="button" disabled={busy || !customerId || !templates.length} onClick={() => personalize(true)}>
        {busy ? 'Preparando…' : 'Sugerir campanha'}
      </button>
      <button className="button outline" type="button" disabled={!current} onClick={download}>Baixar HTML</button>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    {preview && <p role="status" className="muted">
      {preview.purchases.count} {preview.purchases.count === 1 ? 'pedido confirmado' : 'pedidos confirmados'}
      {preview.purchases.days != null && ' · Último pedido há ' + preview.purchases.days + ' dias'}
      {' · Campanha sugerida — ' + templates.find(item => item.id === preview.suggested)?.label}
    </p>}
    {current && <div className="marketing-preview">
      <div className="row between actions">
        <p><strong>Assunto</strong> · {current.subject}</p>
        <div className="row actions" aria-label="Largura da prévia">
          <button className={mobile ? 'button outline' : 'button primary'} aria-pressed={!mobile} type="button" onClick={() => setMobile(false)}>Desktop</button>
          <button className={mobile ? 'button primary' : 'button outline'} aria-pressed={mobile} type="button" onClick={() => setMobile(true)}>Celular</button>
        </div>
      </div>
      <iframe className={mobile ? 'marketing-preview-mobile' : undefined} title={'Prévia de ' + current.label} sandbox="" srcDoc={html} loading="lazy" />
    </div>}
  </section></>;
}
