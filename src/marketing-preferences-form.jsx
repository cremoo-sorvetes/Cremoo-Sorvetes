import React, { useRef, useState } from 'react';
import { CaretDown, EnvelopeSimple } from '@phosphor-icons/react';
import { marketingFields, marketingPreferences } from './marketing-preferences.js';

export function MarketingPreferences({ customer, save }) {
  const [edits, setEdits] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const saving = useRef(false);
  const draft = edits ?? marketingPreferences(customer.marketing);
  const change = (field, value) => {
    setResult(null);
    setEdits(previous => ({ ...(previous ?? marketingPreferences(customer.marketing)), [field]: value }));
  };
  return <details className="panel settings marketing-preferences">
    <summary><EnvelopeSimple size={22} aria-hidden="true" />
      <strong>Preferências de e-mail</strong><CaretDown size={18} aria-hidden="true" /></summary>
    <form onSubmit={async event => {
      event.preventDefault();
      if (saving.current) return;
      saving.current = true;
      setBusy(true);
      setResult(null);
      try {
        const saved = await save(marketingPreferences(draft));
        setEdits(null);
        setResult({ message: saved.subscribed ? 'Preferências salvas.' : 'Você saiu da lista de marketing.' });
      } catch (failure) { setResult({ error: true, message: failure.message || 'Não foi possível salvar suas preferências.' }); }
      finally { saving.current = false; setBusy(false); }
    }}>
      <label className="check"><input type="checkbox" disabled={busy} checked={draft.subscribed} onChange={event => change('subscribed', event.target.checked)} />
        Receber novidades da MooBerry por e-mail</label>
      {draft.subscribed && <>
        <label className="check"><input type="checkbox" disabled={busy} checked={Boolean(draft.adult)} onChange={event => change('adult', event.target.checked)} />
          Tenho 18 anos ou mais e quero receber sugestões personalizadas</label>
      </>}
      {draft.subscribed && draft.adult && <>
        <p className="muted">Podemos usar seus pedidos e as respostas abaixo para personalizar as mensagens. Os três campos são opcionais.</p>
        <div className="form-grid">
          {Object.entries(marketingFields).map(([key, { label, choices }]) => <label key={key}>
            {label}
            <span className="marketing-preference-select">
              <select name={key} value={draft[key] ?? ''} disabled={busy} onChange={event => change(key, event.currentTarget.value)}>
                <option value="">Prefiro não informar</option>
                {Object.entries(choices).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
              </select>
              <CaretDown size={18} aria-hidden="true" />
            </span>
          </label>)}
        </div>
      </>}
      {result && <p className={result.error ? 'error' : 'muted'} role={result.error ? 'alert' : 'status'}>{result.message}</p>}
      <button className="button outline" disabled={busy}>{busy ? 'Salvando…' : 'Salvar preferências'}</button>
    </form>
  </details>;
}
