import React, { useEffect, useState } from 'react';
import { money } from './store';
import { href, useShop } from './ui';
import { cloudEnabled, cloudRequest } from './cloud-client';

async function gateway(path, data) {
  if (cloudEnabled) return cloudRequest('/api/cash-gateway/' + path, data);
  const response = await fetch('/api/cash-gateway/' + path, data ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  } : undefined);
  const result = await response.json().catch(() => { throw new Error('O serviço local do gateway está indisponível.'); });
  if (!response.ok) throw new Error(result?.error || 'O serviço local do gateway está indisponível.');
  return result;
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

  return <section className="panel settings gateway-settings">
    <div className="row between"><h2>Gateway de boletos</h2><span className={config ? 'badge good' : 'badge'}>{config ? 'Asaas configurado' : 'Aguardando configuração'}</span></div>
    <p className="muted">Emissão de boletos para os depósitos de caixa. O ID do pagador vem do cadastro de clientes da sua conta Asaas.</p>
    {ready && <form onSubmit={submit}>
      <div className="form-grid">
        <label>Gateway<input readOnly value="Asaas" /></label>
        <label>Ambiente<select value={mode} onChange={event => setMode(event.target.value)}><option value="sandbox">Sandbox · testes</option><option value="production">Produção · boletos reais</option></select></label>
        <label>ID do pagador no Asaas<input name="payer" defaultValue={config?.payer ?? ''} placeholder="cus_..." pattern="cus_[a-zA-Z0-9]+" required /></label>
        <label>Vencimento após emissão (dias)<input name="days" type="number" min="1" max="30" defaultValue={config?.days ?? 2} required /></label>
      </div>
      <label>Chave de API<input name="key" type="password" autoComplete="new-password" required={config?.mode !== mode} placeholder={config?.mode === mode ? 'Preencha para substituir a chave' : undefined} /></label>
      {mode === 'production' && <p className="notice">Em produção, fechar um caixa com cédulas para depósito emite uma cobrança pelo Asaas.</p>}
      <button className="button primary" disabled={busy}>{busy ? 'Validando…' : 'Validar e salvar gateway'}</button>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}

export function useDepositBoleto() {
  const { setData, cloud, flushCloud, reload } = useShop();
  const [attempts, setAttempts] = useState({});
  async function issue(shift) {
    if (!shift.deposit || shift.boleto || attempts[shift.id]?.busy) return;
    setAttempts(current => ({ ...current, [shift.id]: { busy: true } }));
    try {
      if (cloud && !await flushCloud()) throw new Error('Aguarde o fechamento ser registrado no banco da loja.');
      const boleto = await gateway('issue', { id: shift.id, opening: shift.opening, notes: shift.notes, day: shift.businessDay });
      if (cloud) await reload();
      else setData(current => ({ ...current, shifts: current.shifts.map(item => item.id === shift.id ? { ...item, boleto } : item) }));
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
      {attempt?.error && <p className="error" role="alert">{attempt.error} <a href={href('settings')}>Configurações</a></p>}
      <button className="button outline" disabled={attempt?.busy} onClick={() => deposits.issue(shift)}>{attempt?.busy ? 'Consultando o Asaas…' : 'Emitir ou consultar boleto'}</button>
    </>}
  </section>;
}
