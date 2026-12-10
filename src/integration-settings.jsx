import React, { useState } from 'react';
import { cloudRequest } from './cloud-client';
import { ProviderLogo } from './provider-logo';
import { useShopResource } from './ui';

const path = '/api/integrations?provider=resend';

export function IntegrationSettings() {
  const [config, setConfig] = useState(null);
  const [draft, setDraft] = useState({});
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  function input(event) {
    const { name, value } = event.currentTarget;
    setDraft(current => ({ ...current, [name]: value }));
  }

  useShopResource('marketing', async active => {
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
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { config } = await cloudRequest(path, Object.fromEntries(new FormData(form)));
      setConfig(config);
      setDraft({});
      form.elements.namedItem('key').value = '';
      setMessage('A Resend aceitou o envio simulado e salvamos a configuração.');
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  return <section className="panel settings integration-settings" aria-labelledby="resend-title">
    <div className="row between settings-card-heading">
      <h2 id="resend-title"><ProviderLogo provider="resend" /></h2>
      <span className={config ? 'badge good' : 'badge'}>{config ? 'Remetente validado' : 'Aguardando configuração'}</span>
    </div>
    <p className="muted">Configure o remetente de e-mail dos canais de marketing da loja.</p>
    {ready && <form onSubmit={save}>
      <div className="form-grid settings-field-grid">
        <label>Nome do remetente<input name="name" value={draft.name ?? config?.name ?? 'MooBerry'} onChange={input} maxLength={80} required /></label>
        <label>E-mail remetente<input name="sender" type="email" value={draft.sender ?? config?.sender ?? ''} onChange={input} maxLength={254} required />
          <small>Use um endereço de um domínio verificado na Resend.</small></label>
      </div>
      <label>Chave de API Resend<input name="key" type="password" autoComplete="new-password" required={!config?.hasKey}
        maxLength={203} placeholder={config?.hasKey ? 'Chave salva · preencha para substituir' : 're_…'} />
        <small>Uma chave com permissão Sending access para esse domínio é suficiente.</small>
      </label>
      <small>Ao salvar, o painel envia apenas um teste ao endereço de simulação da Resend.</small>
      <button className="button primary" disabled={busy}>{busy ? 'Validando…' : 'Validar remetente e salvar'}</button>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <a href="https://resend.com/docs/dashboard/domains/introduction" target="_blank" rel="noreferrer">Como verificar um domínio na Resend</a>
  </section>;
}
