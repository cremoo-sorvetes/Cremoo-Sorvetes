import React, { useState } from 'react';
import { cloudRequest } from './cloud-client';
import { OptionPicker } from './option-picker';
import { ProviderLogo } from './provider-logo';
import { useShopResource } from './ui';

const stoneModes = [
  { value: 'sandbox', label: 'Sandbox · testes' },
  { value: 'production', label: 'Produção' }
];
const integrations = {
  stone: {
    description: 'Conexão com Pagar.me para a maquininha e o checkout online do delivery.',
    action: 'Testar conexão e salvar', status: 'Chave validada', success: 'Credenciais da API validadas e salvas.',
    docs: 'https://connect-stone.stone.com.br/reference/autentica%C3%A7%C3%A3o-copy-1'
  },
  resend: {
    description: 'Configure o remetente de e-mail dos canais de marketing da loja.',
    action: 'Validar remetente e salvar', status: 'Remetente validado', success: 'A Resend aceitou o envio simulado e salvamos a configuração.',
    docs: 'https://resend.com/docs/dashboard/domains/introduction'
  }
};

export function IntegrationSettings({ provider }) {
  const integration = integrations[provider];
  const stone = provider === 'stone';
  const path = '/api/integrations?provider=' + provider;
  const [config, setConfig] = useState(null);
  const [draft, setDraft] = useState({});
  const mode = draft.mode ?? config?.mode ?? 'sandbox';
  const stoneCode = draft.stoneCode ?? config?.stoneCode ?? '';
  const change = (field, value) => setDraft(current => ({ ...current, [field]: value }));
  const input = event => change(event.currentTarget.name, event.currentTarget.value);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const reuseKey = config?.hasKey && (!stone || (mode === config.mode && stoneCode.trim() === config.stoneCode));

  useShopResource(stone ? 'gateways' : 'marketing', async active => {
    try {
      const result = await cloudRequest(path);
      if (!active()) return;
      setConfig(result.config);
      setReady(true);
    } catch (failure) { if (active() && !ready) setError(failure.message); }
  }, !busy);

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError('');
    setMessage('');
    const settings = stone ? { mode, stoneCode, serial: fields.get('serial'), serviceReferer: fields.get('serviceReferer') }
      : { sender: fields.get('sender'), name: fields.get('name') };
    try {
      const { config } = await cloudRequest(path, { ...settings, key: fields.get('key') });
      setConfig(config);
      setDraft({});
      form.elements.namedItem('key').value = '';
      setMessage(integration.success);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  return <section className="panel settings integration-settings" aria-labelledby={provider + '-title'}>
    <div className="row between settings-card-heading">
      <h2 id={provider + '-title'}><ProviderLogo provider={provider} /></h2>
      <span className={config ? 'badge good' : 'badge'}>{config ? integration.status : 'Aguardando configuração'}</span>
    </div>
    <p className="muted">{integration.description}</p>
    {ready && <form onSubmit={save}>
      <div className="form-grid settings-field-grid">{stone ? <>
        <OptionPicker label="Ambiente" value={mode} options={stoneModes} onChange={value => change('mode', value)} />
        <label>StoneCode<input name="stoneCode" value={stoneCode} onChange={input} inputMode="numeric"
          pattern="[0-9]{4,20}" maxLength={20} required /><small>Código do estabelecimento vinculado à conta Stone.</small></label>
        <label>Número de série da maquininha<input name="serial" value={draft.serial ?? config?.serial ?? ''} onChange={input} maxLength={40} />
          <small>Opcional. Código de série do terminal exibido na maquininha.</small></label>
        <label>Identificador da integração<input name="serviceReferer" value={draft.serviceReferer ?? config?.serviceReferer ?? ''} onChange={input} maxLength={100} />
          <small>Opcional. Use o ServiceRefererName informado pela Stone no Partner Hub.</small></label>
      </> : <>
        <label>Nome do remetente<input name="name" value={draft.name ?? config?.name ?? 'Cremoo'} onChange={input} maxLength={80} required /></label>
        <label>E-mail remetente<input name="sender" type="email" value={draft.sender ?? config?.sender ?? ''} onChange={input} maxLength={254} required />
          <small>Use um endereço de um domínio verificado na Resend.</small></label>
      </>}</div>
      <label>{stone ? 'Secret Key Pagar.me' : 'Chave de API Resend'}<input name="key" type="password" autoComplete="new-password"
        required={!reuseKey} maxLength={203} placeholder={reuseKey ? 'Chave salva · preencha para substituir' : (stone ? 'sk_…' : 're_…')} />
        <small>{stone ? 'Use a chave da conta vinculada ao StoneCode correspondente ao ambiente acima.' : 'Uma chave com permissão Sending access para esse domínio é suficiente.'}</small>
      </label>
      <small>{stone ? (mode === 'production' ? 'Ao validar e salvar, esta conta será usada para cobrar pedidos do delivery.' : 'O checkout em sandbox está disponível em uma implantação de testes.')
        : 'Ao salvar, o painel envia apenas um teste ao endereço de simulação da Resend.'}</small>
      <button className="button primary" disabled={busy}>{busy ? 'Validando…' : integration.action}</button>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <a href={integration.docs} target="_blank" rel="noreferrer">{stone ? 'Onde obter as credenciais da Stone' : 'Como verificar um domínio na Resend'}</a>
  </section>;
}
