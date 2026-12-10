import React, { useRef, useState } from 'react';
import { cloudRequest } from './cloud-client';
import { Dialog } from './ui';

const callFiscal = (mode, body) => cloudRequest('/api/fiscal?provider=native', { ...body, mode });
const environmentName = mode => mode === 'production' ? 'Produção' : 'Homologação';

function downloadBase64(file, name, type) {
  const binary = Uint8Array.from(atob(file), char => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([binary], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function NativeFiscalArchive({ mode }) {
  const [month, setMonth] = useState('');
  const [events, setEvents] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function run(action) {
    setBusy(action);
    setError('');
    try {
      if (action === 'logs') setEvents((await callFiscal(mode, { action: 'native-logs' })).events);
      else {
        const { file } = await callFiscal(mode, { action: 'native-export', month });
        downloadBase64(file, 'mooberry-nfce-' + (mode === 'production' ? 'producao-' : 'homologacao-') + month + '.zip', 'application/zip');
      }
    } catch (failure) { setError(failure.message); }
    finally { setBusy(''); }
  }
  return <fieldset>
    <legend>Exportação de XMLs e logs · {environmentName(mode)}</legend>
    <div className="row actions">
      <label>Mês da emissão<input type="month" value={month} onChange={event => setMonth(event.target.value)} /></label>
      <button className="button outline" type="button" disabled={Boolean(busy) || !month} onClick={() => run('export')}>Baixar ZIP</button>
      <button className="button outline" type="button" disabled={Boolean(busy)} onClick={() => run('logs')}>Consultar logs</button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {events && (events.length ? <ul className="plain-list">{events.map(log => <li key={log.id}>
      <strong>{log.event}</strong> · {log.created_at} UTC{log.reference ? ' · ' + log.reference : ''}
    </li>)}</ul> : <p className="muted">Sem eventos registrados.</p>)}
  </fieldset>;
}

export function NativeFiscalTools({ mode, configured, report }) {
  const [busy, setBusy] = useState(false);
  const pfxInput = useRef(null);
  const passwordInput = useRef(null);
  async function run(task) {
    if (busy) return;
    setBusy(true);
    report('');
    try { await task(); }
    catch (error) { report(error.message, true); }
    finally { setBusy(false); }
  }
  return <fieldset>
    <legend>Certificado digital e conexão · {environmentName(mode)}</legend>
    {!configured ? <p className="notice">Configure a URL HTTPS e o token deste ambiente na Vercel para cadastrar o certificado A1.</p> : <>
      <label>Certificado A1<input ref={pfxInput} type="file" accept=".pfx,.p12" /></label>
      <label>Senha do certificado<input ref={passwordInput} type="password" autoComplete="new-password" /></label>
      <div className="row actions">
        <button type="button" className="button outline" disabled={busy} onClick={() => run(async () => {
          const input = pfxInput.current;
          const password = passwordInput.current;
          const file = input.files?.[0];
          if (!file || file.size > 256000 || !password.value) throw new Error('Selecione um arquivo A1 de até 250 KB e informe a senha.');
          const bytes = new Uint8Array(await file.arrayBuffer());
          let text = '';
          for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
          const result = await callFiscal(mode, { action: 'native-certificate', pfx: btoa(text), password: password.value });
          input.value = '';
          password.value = '';
          report('Certificado validado e armazenado. Validade: ' + new Date(result.validUntil).toLocaleDateString('pt-BR'));
        })}>Gravar certificado A1</button>
        <button type="button" className="button outline" disabled={busy} onClick={() => run(async () => {
          const result = await callFiscal(mode, { action: 'native-status' });
          const ready = result.environment === mode && result.serviceCode === '107';
          report(ready ? 'SEFAZ GO disponível · ' + environmentName(mode) : 'Status da SEFAZ: ' + result.serviceCode, !ready);
        })}>Consultar status da SEFAZ</button>
      </div>
    </>}
  </fieldset>;
}

export function NativeFiscalFileLinks({ orderId, xmlOnly = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function download(type) {
    setBusy(true);
    setError('');
    try {
      const { file } = await cloudRequest('/api/fiscal?' + new URLSearchParams({ order: orderId, file: type }));
      downloadBase64(file, type === 'xml' ? `nfce-${orderId}.xml` : `danfe-${orderId}-${type.slice(3)}mm.pdf`, type === 'xml' ? 'application/xml' : 'application/pdf');
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <>
    <div className="row actions">
      {(xmlOnly ? [['xml', 'Baixar XML']] : [['xml', 'Baixar XML'], ['pdf58', 'DANFE 58 mm'], ['pdf80', 'DANFE 80 mm']]).map(([kind, label]) => (
        <button key={kind} type="button" className="button outline" disabled={busy} onClick={() => download(kind)}>{label}</button>
      ))}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </>;
}

export function NativeFiscalEvent({ close, orderId, mode, saved }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  async function send(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const result = await callFiscal(mode, {
        action: orderId ? 'native-cancel' : 'native-inutilize', orderId,
        justification: fields.get('justification'), first: fields.get('first'), last: fields.get('last')
      });
      setStatus({ error: result.status !== 'closed', message: [result.code, result.message].filter(Boolean).join(' · ') || 'Consulte o retorno do evento na SEFAZ.' });
      if (result.status === 'closed') await saved();
    } catch (error) { setStatus({ error: true, message: error.message }); }
    finally { setBusy(false); }
  }
  return <Dialog title={(orderId ? 'Cancelar NFC-e' : 'Inutilizar numeração') + ' · ' + environmentName(mode)} close={close}>
    <form onSubmit={send}>
      {!orderId && <div className="form-grid">
        <label>Número inicial<input name="first" type="number" min={1} max={999999999} required /></label>
        <label>Número final<input name="last" type="number" min={1} max={999999999} required /></label>
      </div>}
      <label>Justificativa<textarea name="justification" minLength={15} maxLength={255} required /></label>
      {status && <p role={status.error ? 'alert' : 'status'} className={status.error ? 'error' : undefined}>{status.message}</p>}
      <button className="button primary" disabled={busy || status?.error === false}>{busy ? 'Consultando…' : 'Enviar evento à SEFAZ'}</button>
    </form>
  </Dialog>;
}
