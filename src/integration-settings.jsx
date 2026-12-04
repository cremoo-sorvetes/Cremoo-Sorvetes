import React, { useEffect, useState } from 'react';
import { cloudRequest } from './cloud-client';
import { OptionPicker } from './option-picker';
import { ProviderLogo } from './provider-logo';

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
  const [mode, setMode] = useState('sandbox');
  const [stoneCode, setStoneCode] = useState('');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const reuseKey = config?.hasKey && (!stone || (mode === config.mode && stoneCode.trim() === config.stoneCode));

  useEffect(() => {
    let active = true;
    cloudRequest(path).then(result => {
      if (!active) return;
      setConfig(result.config);
      setMode(result.config?.mode ?? 'sandbox');
      setStoneCode(result.config?.stoneCode ?? '');
      setReady(true);
    }).catch(failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [path]);

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError('');
    setMessage('');
    const settings = stone ? { mode, stoneCode, serial: fields.get('serial'), serviceReferer: fields.get('serviceReferer'), delivery: fields.get('delivery') === 'on' }
      : { sender: fields.get('sender'), name: fields.get('name') };
    try {
      const { config } = await cloudRequest(path, { ...settings, key: fields.get('key') });
      setConfig(config);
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
        <OptionPicker label="Ambiente" value={mode} options={stoneModes} onChange={setMode} />
        <label>StoneCode<input value={stoneCode} onChange={event => setStoneCode(event.target.value)} inputMode="numeric"
          pattern="[0-9]{4,20}" maxLength={20} required /><small>Código do estabelecimento vinculado à conta Stone.</small></label>
        <label>Número de série da maquininha<input name="serial" defaultValue={config?.serial ?? ''} maxLength={40} />
          <small>Opcional. Código de série do terminal exibido na maquininha.</small></label>
        <label>Identificador da integração<input name="serviceReferer" defaultValue={config?.serviceReferer ?? ''} maxLength={100} />
          <small>Opcional. Use o ServiceRefererName informado pela Stone no Partner Hub.</small></label>
      </> : <>
        <label>Nome do remetente<input name="name" defaultValue={config?.name ?? 'Cremoo'} maxLength={80} required /></label>
        <label>E-mail remetente<input name="sender" type="email" defaultValue={config?.sender ?? ''} maxLength={254} required />
          <small>Use um endereço de um domínio verificado na Resend.</small></label>
      </>}</div>
      <label>{stone ? 'Secret Key Pagar.me' : 'Chave de API Resend'}<input name="key" type="password" autoComplete="new-password"
        required={!reuseKey} maxLength={203} placeholder={reuseKey ? 'Chave salva · preencha para substituir' : (stone ? 'sk_…' : 're_…')} />
        <small>{stone ? 'Use a chave da conta vinculada ao StoneCode correspondente ao ambiente acima.' : 'Uma chave com permissão Sending access para esse domínio é suficiente.'}</small>
      </label>
      {stone && <label className="check"><input name="delivery" type="checkbox" defaultChecked={config?.delivery} />
        Usar Pagar.me para novas cobranças do delivery</label>}
      <small>{stone ? 'O teste consulta a API da conta. A cobrança no PDV exige ativação do Connect e integração do terminal.'
        : 'Ao salvar, o painel envia apenas um teste ao endereço de simulação da Resend.'}</small>
      <button className="button primary" disabled={busy}>{busy ? 'Validando…' : integration.action}</button>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <a href={integration.docs} target="_blank" rel="noreferrer">{stone ? 'Onde obter as credenciais da Stone' : 'Como verificar um domínio na Resend'}</a>
  </section>;
}
