import React, { useEffect, useState } from 'react';
import { money } from './store';
import { href, useShop } from './ui';
import { cloudRequest } from './cloud-client';
import { OptionPicker } from './option-picker';
import { ProviderLogo } from './provider-logo';

const asaasModes = [
  { value: 'sandbox', label: 'Sandbox · testes' },
  { value: 'production', label: 'Produção · cobranças reais' }
];

async function gateway(path, data) {
  return cloudRequest('/api/cash-gateway/' + path, data);
}

export function GatewaySettings() {
  const [config, setConfig] = useState(null);
  const [mode, setMode] = useState('sandbox');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    gateway('settings').then(result => {
      if (!mounted) return;
      setConfig(result);
      setMode(result?.mode ?? 'sandbox');
      setReady(true);
    }).catch(failure => { if (mounted) setError(failure.message); });
    return () => { mounted = false; };
  }, []);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError('');
    setMessage('');
    try {
      setConfig(await gateway('settings', {
        mode, payer: fields.get('payer').trim(), key: fields.get('key'), days: fields.get('days')
      }));
      form.elements.namedItem('key').value = '';
      setMessage('Gateway validado e salvo.');
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  return <section className="panel settings gateway-settings" aria-labelledby="asaas-title">
    <div className="row between settings-card-heading"><h2 id="asaas-title"><ProviderLogo provider="asaas" /></h2><span className={config ? 'badge good' : 'badge'}>{config ? 'Configurado' : 'Aguardando configuração'}</span></div>
    <p className="muted">Cobrança online do delivery e boletos para os depósitos do caixa.</p>
    {ready && <form onSubmit={submit}>
      <div className="form-grid settings-field-grid">
        <OptionPicker label="Ambiente" value={mode} options={asaasModes} onChange={setMode} />
        <label>ID do pagador no Asaas<input name="payer" defaultValue={config?.payer ?? ''} placeholder="cus_..." pattern="cus_[a-zA-Z0-9]+" required />
          <small>Use o ID do cliente cadastrado na sua conta Asaas.</small></label>
        <label>Vencimento após emissão (dias)<input name="days" type="number" min="1" max="30" defaultValue={config?.days ?? 2} required /></label>
        <label>Chave de API<input name="key" type="password" autoComplete="new-password" required={config?.mode !== mode} placeholder={config?.mode === mode ? 'Preencha para substituir a chave' : undefined} /></label>
      </div>
      {mode === 'production' && <p className="notice">Em produção, fechar um caixa com cédulas para depósito emite uma cobrança pelo Asaas.</p>}
      <button className="button primary" disabled={busy}>{busy ? 'Validando…' : 'Validar e salvar gateway'}</button>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}

export function useDepositBoleto() {
  const { flushCloud, reload } = useShop();
  const [attempts, setAttempts] = useState({});
  async function issue(shift) {
    if (!shift.deposit || shift.boleto || attempts[shift.id]?.busy) return;
    setAttempts(current => ({ ...current, [shift.id]: { busy: true } }));
    try {
      if (!await flushCloud()) throw new Error('Aguarde o fechamento ser registrado no banco da loja.');
      await gateway('issue', { id: shift.id });
      await reload();
      setAttempts(current => ({ ...current, [shift.id]: {} }));
    } catch (failure) {
      setAttempts(current => ({ ...current, [shift.id]: { error: failure.message } }));
    }
  }
  return { attempts, issue };
}

export function DepositBoleto({ shift, deposits }) {
  if (shift.deposit === undefined) return <p className="muted">Contagem de cédulas indisponível neste fechamento antigo.</p>;
  if (!shift.deposit) return <p className="muted">Sem cédulas disponíveis para depósito após reservar o fundo de caixa.</p>;
  const attempt = deposits.attempts[shift.id];
  const boleto = shift.boleto;
  return <section className="deposit-boleto" aria-label="Boleto de depósito">
    <strong>Depósito em cédulas · {money(shift.deposit)}</strong>
    {boleto ? <>
      <small>Asaas · {boleto.mode === 'sandbox' ? 'Sandbox · ' : ''}Vencimento {boleto.dueDate?.split('-').reverse().join('/')}</small>
      <a className="button outline" href={boleto.pdfUrl} target="_blank" rel="noopener noreferrer">Abrir boleto em PDF</a>
    </> : <>
      {attempt?.error && <p className="error" role="alert">{attempt.error} <a href={href('settings-gateways')}>Gateways</a></p>}
      <button className="button outline" disabled={attempt?.busy} onClick={() => deposits.issue(shift)}>{attempt?.busy ? 'Consultando o Asaas…' : 'Emitir ou consultar boleto'}</button>
    </>}
  </section>;
}
