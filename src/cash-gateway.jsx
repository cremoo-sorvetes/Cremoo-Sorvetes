import React, { useRef, useState } from 'react';
import { money } from './store';
import { href, useShop, useShopResource } from './ui';
import { cloudRequest } from './cloud-client';
import { OptionPicker } from './option-picker';
import { ProviderLogo } from './provider-logo';

const bankingModes = [
  { value: 'sandbox', label: 'Sandbox · testes' },
  { value: 'production', label: 'Produção · cobranças reais' }
];

async function gateway(path, data) {
  return cloudRequest('/api/cash-gateway/' + path, data);
}

export function GatewaySettings() {
  const [config, setConfig] = useState(null);
  const [draft, setDraft] = useState({});
  const mode = draft.mode ?? config?.mode ?? 'sandbox';
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useShopResource('gateways', async active => {
    try {
      const result = await gateway('settings');
      if (!active()) return;
      setConfig(result);
      setReady(true);
    } catch (failure) { if (active() && !ready) setError(failure.message); }
  }, !busy);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError('');
    setMessage('');
    try {
      setConfig(await gateway('settings', {
        mode, accountId: fields.get('accountId').trim(), days: fields.get('days')
      }));
      setDraft({});
      setMessage('Gateway validado e salvo.');
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  return <section className="panel settings gateway-settings" aria-labelledby="banking-title">
    <div className="row between settings-card-heading"><h2 id="banking-title"><ProviderLogo provider="stone-banking" /> Banking</h2><span className={config ? 'badge good' : 'badge'}>{config ? 'Configurado' : 'Aguardando configuração'}</span></div>
    <p className="muted">Cash-in por boleto de depósito e cash-out por Pix na Conta Stone.</p>
    {ready && <form onSubmit={submit}>
      <div className="form-grid settings-field-grid">
        <OptionPicker label="Ambiente" value={mode} options={bankingModes}
          onChange={value => setDraft(current => ({ ...current, mode: value, accountId: undefined }))} />
        <label>ID da Conta Stone<input name="accountId" value={draft.accountId ?? (config?.mode === mode ? config.accountId : '')}
          onChange={event => setDraft(current => ({ ...current, accountId: event.target.value }))} maxLength={36} required />
          <small>Use o account_id da Stone Banking. O Client ID e a chave RSA ficam na Vercel.</small></label>
        <label>Vencimento após emissão (dias)<input name="days" type="number" min="1" max="30" value={draft.days ?? config?.days ?? 2}
          onChange={event => setDraft(current => ({ ...current, days: event.target.value }))} required /></label>
      </div>
      {mode === 'production' && <p className="notice">Boleto e Pix de produção movimentam a Conta Stone real.</p>}
      <button className="button primary" disabled={busy}>{busy ? 'Validando…' : 'Validar e salvar gateway'}</button>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}

export function useDepositBoleto() {
  const { flushCloud, reload } = useShop();
  const [attempts, setAttempts] = useState({});
  const locked = useRef(new Set());
  async function issue(shift) {
    if (!shift.deposit || shift.boleto || locked.current.has(shift.id)) return;
    locked.current.add(shift.id);
    setAttempts(current => ({ ...current, [shift.id]: { busy: true } }));
    try {
      if (!await flushCloud()) throw new Error('Aguarde o fechamento ser registrado no banco da loja.');
      await gateway('issue', { id: shift.id });
      await reload();
      setAttempts(current => ({ ...current, [shift.id]: {} }));
    } catch (failure) {
      setAttempts(current => ({ ...current, [shift.id]: { error: failure.message } }));
    } finally { locked.current.delete(shift.id); }
  }
  return { attempts, issue };
}

export function DepositBoleto({ shift, deposits }) {
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState('');
  async function download() {
    setPdfBusy(true);
    setPdfError('');
    try {
      const { file } = await gateway('pdf', { id: shift.id });
      const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(file), char => char.charCodeAt(0))], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'boleto-caixa-' + shift.businessDay + '.pdf';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) { setPdfError(failure.message); }
    finally { setPdfBusy(false); }
  }
  if (shift.deposit === undefined) return <p className="muted">Contagem de cédulas indisponível neste fechamento antigo.</p>;
  if (!shift.deposit) return <p className="muted">Sem cédulas disponíveis para depósito após reservar o fundo de caixa.</p>;
  const attempt = deposits.attempts[shift.id];
  const boleto = shift.boleto;
  return <section className="deposit-boleto" aria-label="Boleto de depósito">
    <strong>Depósito em cédulas · {money(shift.deposit)}</strong>
    {boleto ? <>
      <small>{boleto.provider ?? 'Asaas'} · {boleto.mode === 'sandbox' ? 'Sandbox · ' : ''}Vencimento {boleto.dueDate?.split('-').reverse().join('/')}</small>
      {boleto.provider === 'Stone' ? <button className="button outline" disabled={pdfBusy} onClick={download}>Baixar boleto em PDF</button>
        : <a className="button outline" href={boleto.pdfUrl} target="_blank" rel="noopener noreferrer">Abrir boleto em PDF</a>}
      {pdfError && <p className="error" role="alert">{pdfError}</p>}
    </> : <>
      {attempt?.error && <p className="error" role="alert">{attempt.error} <a href={href('settings-gateways')}>Gateways</a></p>}
      <button className="button outline" disabled={attempt?.busy} onClick={() => deposits.issue(shift)}>{attempt?.busy ? 'Consultando o gateway…' : 'Emitir ou consultar boleto'}</button>
    </>}
  </section>;
}
