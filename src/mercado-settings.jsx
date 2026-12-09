import React, { useState } from 'react';
import { cloudRequest } from './cloud-client';
import { ProviderLogo } from './provider-logo';
import { useShopResource } from './ui';

const endpoint = '/api/integrations?provider=mercado-pago';
const channels = [
  ['point', 'Point Smart 2 · PDV', 'point-webhook',
    'Vincule a maquininha à sua loja e configure o modo PDV. Use o ID completo listado pelo Mercado Pago.',
    'https://www.mercadopago.com.br/developers/pt/docs/mp-point/configure-terminal'],
  ['online', 'Checkout Pro · Delivery', 'mercado-webhook',
    'Use as credenciais da aplicação Checkout Pro com a API de Orders para receber Pix e crédito no delivery.',
    'https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-orders/create-order?scope=prod']
];

function MercadoChannel({ details, config, onSave }) {
  const [channel, label, webhook, description, docs] = details;
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setFeedback(null);
    setBusy(true);
    try {
      await onSave({ channel, ...Object.fromEntries(fields) });
      form.elements.token.value = '';
      form.elements.secret.value = '';
      setFeedback({ message: 'Credenciais validadas e salvas.' });
    } catch (error) { setFeedback({ error: true, message: error.message }); }
    finally { setBusy(false); }
  }

  return <section className="panel settings integration-settings">
    <div className="row between settings-card-heading">
      <h3>{label}</h3><span className={config ? 'badge good' : 'badge'}>{config ? 'Conectado' : 'Aguardando configuração'}</span>
    </div>
    <p className="muted">{description} <a href={docs} target="_blank" rel="noreferrer">Instruções do Mercado Pago</a></p>
    <form onSubmit={save}>
      {channel === 'point' && <label>ID do terminal Point<input name="terminalId" defaultValue={config?.terminalId ?? ''} maxLength={100} required /></label>}
      <div className="form-grid settings-field-grid">
        <label>Access Token de produção<input name="token" type="password" autoComplete="new-password"
          required={!config?.hasToken} placeholder={config?.hasToken ? 'Token salvo' : 'APP_USR-…'} maxLength={238} /></label>
        <label>Assinatura secreta do webhook<input name="secret" type="password" autoComplete="new-password"
          required={!config?.hasSecret} placeholder={config?.hasSecret ? 'Assinatura salva' : undefined} maxLength={200} /></label>
      </div>
      <label>URL do webhook de Orders<input readOnly value={new URL('/api/delivery-payment/' + webhook, window.location.origin).href}
        onFocus={event => event.currentTarget.select()} /><small>Cadastre esta URL na aplicação e selecione o evento de Orders do produto.</small></label>
      {feedback && <p className={feedback.error ? 'error' : 'muted'} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
      <button className="button primary" disabled={busy}>{busy ? 'Validando…' : 'Validar e salvar'}</button>
    </form>
  </section>;
}

export function MercadoSettings() {
  const [config, setConfig] = useState(null);
  const [error, setError] = useState('');
  useShopResource('gateways', async active => {
    try {
      const result = await cloudRequest(endpoint);
      if (active()) { setConfig(result.config); setError(''); }
    } catch (failure) { if (active()) setError(failure.message); }
  });
  async function save(fields) {
    const result = await cloudRequest(endpoint, fields);
    setConfig(current => ({ ...current, [fields.channel]: result.config[fields.channel] }));
  }
  return <div className="settings-gateways">
    <h2><ProviderLogo provider="mercado-pago" /></h2>
    {error && <p className="error" role="alert">{error}</p>}
    {config ? channels.map(details => <MercadoChannel key={details[0]} details={details} config={config[details[0]]} onSave={save} />)
      : !error && <p role="status">Carregando a integração…</p>}
  </div>;
}
