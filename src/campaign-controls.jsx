import React, { useState } from 'react';
import { campaigns } from '../server/marketing.js';
import { cloudRequest } from './cloud-client';
import { parseCash } from './cash-closing.js';
import { money } from './store';
import { OptionPicker } from './option-picker';
import { useShop } from './ui';

const endpoint = '/api/integrations?provider=marketing';
const segments = Object.entries(campaigns).map(([value, item]) => ({ value, label: item.label }));
const blankCoupon = { code: '', type: 'percent', active: true, amount: '', minimum: '', expires: '', segment: '', customerId: '' };
const decimal = value => value == null ? '' : (value / 100).toFixed(2).replace('.', ',');

export function CampaignControls({ settings, lastRun, onSaved }) {
  const { data } = useShop();
  const [draft, setDraft] = useState(null);
  const config = draft ?? settings;
  const setConfig = updater => setDraft(current => typeof updater === 'function' ? updater(current ?? settings) : updater);
  const [segment, setSegment] = useState('welcome');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const rule = config.rules[segment] ?? {};
  function update(field, value) {
    setConfig(previous => ({ ...previous, rules: { ...previous.rules, [segment]: { ...previous.rules[segment], [field]: value } } }));
  }
  const coupons = Object.values(data.coupons ?? {}).filter(item => !item.customerId && (!item.segment || item.segment === segment));
  return <section className="panel settings" aria-labelledby="campaign-config-title">
    <h2 id="campaign-config-title">Campanhas automáticas</h2>
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      setFeedback(null);
      try {
        const result = await cloudRequest(endpoint, { action: 'settings', ...config, cooldown: Number(config.cooldown) });
        onSaved(result.config);
        setDraft(null);
        setFeedback({ message: 'Configuração das campanhas salva.' });
      } catch (error) { setFeedback({ error: true, message: error.message }); }
      finally { setBusy(false); }
    }}>
      <label className="check"><input type="checkbox" checked={config.enabled} onChange={event => setConfig({ ...config, enabled: event.target.checked })} />
        Ativar envio automático pela Resend</label>
      <label>Intervalo mínimo por cliente (dias)<input type="number" min="3" max="90" required value={config.cooldown}
        onChange={event => setConfig({ ...config, cooldown: event.target.value })} /></label>
      <OptionPicker label="Comportamento" value={segment} onChange={setSegment} options={segments} />
      <label className="check"><input type="checkbox" checked={Boolean(rule.enabled)} onChange={event => update('enabled', event.target.checked)} />
        Ativar este tipo de campanha</label>
      <OptionPicker label="Modelo de e-mail" value={rule.template ?? segment} onChange={value => update('template', value)} options={segments} />
      <label>Assunto do e-mail<input value={rule.subject ?? ''} maxLength={100} onChange={event => update('subject', event.target.value)}
        placeholder="Assunto padrão do modelo" /></label>
      <label>Mensagem personalizada<textarea value={rule.copy ?? ''} maxLength={600} rows={3}
        onChange={event => update('copy', event.target.value)} placeholder="Deixe em branco para usar a mensagem adaptada pelo histórico." />
        <small>Campos disponíveis {'{nome}, {favorito}, {dias} e {pedidos}'}.</small>
      </label>
      <OptionPicker label="Cupom do comportamento" value={rule.coupon ?? ''} onChange={value => update('coupon', value)}
        options={[{ value: '', label: 'Sem cupom' }, ...coupons.map(item => ({ value: item.code, label: item.code + (item.active ? '' : ' · inativo') }))]} />
      <button className="button primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar campanhas'}</button>
      {feedback && <p className={feedback.error ? 'error' : undefined} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
      {lastRun && <p className="muted">Última rotina em {lastRun.day.split('-').reverse().join('/')} · {lastRun.accepted} aceitos pela Resend · {lastRun.failed} sem confirmação</p>}
    </form>
  </section>;
}

export function CouponControls() {
  const { data, reload } = useShop();
  const [draft, setDraft] = useState(blankCoupon);
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const change = (key, value) => setDraft(previous => ({ ...previous, [key]: value }));
  const coupons = Object.values(data.coupons ?? {}).sort((a, b) => a.code.localeCompare(b.code));
  const search = query.trim().toLowerCase();
  const accountChoices = data.customers.filter(item => item.id === draft.customerId)
    .concat(data.customers.filter(item => item.id !== draft.customerId && (item.name.toLowerCase().includes(search) || item.code?.includes(search))).slice(0, 29));
  return <section className="panel settings" aria-labelledby="coupon-config-title">
    <h2 id="coupon-config-title">Cupons de desconto</h2>
    {coupons.length > 0 && <div className="table-wrap"><table>
      <thead><tr><th>Cupom</th><th>Desconto</th><th>Público</th><th>Status</th><th>Ações</th></tr></thead>
      <tbody>{coupons.map(coupon => <tr key={coupon.code}><td><strong>{coupon.code}</strong></td>
        <td>{coupon.type === 'percent' ? decimal(coupon.amount) + '%' : money(coupon.amount)}</td>
        <td>{coupon.customerId ? data.customers.find(item => item.id === coupon.customerId)?.name || 'Conta vinculada' : 'Todos os clientes'}
          {coupon.segment && ' · ' + campaigns[coupon.segment]?.label}</td>
        <td>{coupon.active ? 'Ativo' : 'Inativo'}</td>
        <td><button type="button" className="button outline" disabled={busy} aria-label={'Editar ' + coupon.code} onClick={() => {
          setFeedback(null);
          setDraft({ ...coupon, amount: decimal(coupon.amount), minimum: decimal(coupon.minimum) });
          setEditing(true);
        }}>Editar</button></td>
      </tr>)}</tbody>
    </table></div>}
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      setFeedback(null);
      try {
        await cloudRequest(endpoint, { action: 'coupon', ...draft, amount: parseCash(draft.amount), minimum: draft.minimum ? parseCash(draft.minimum) : 0 });
        await reload();
        setDraft(blankCoupon);
        setEditing(false);
        setFeedback({ message: 'Cupom salvo.' });
      } catch (error) { setFeedback({ error: true, message: error.message }); }
      finally { setBusy(false); }
    }}>
      <div className="form-grid">
        <label>Código do cupom<input value={draft.code} readOnly={editing} maxLength={24} pattern="[A-Z0-9][A-Z0-9\-]{2,23}"
          onChange={event => change('code', event.target.value.toUpperCase())} required /></label>
        <OptionPicker label="Tipo de desconto" value={draft.type} onChange={value => change('type', value)}
          options={[{ value: 'percent', label: 'Porcentagem' }, { value: 'fixed', label: 'Valor fixo em reais' }]} />
        <label>{draft.type === 'percent' ? 'Desconto (%)' : 'Desconto (R$)'}<input inputMode="decimal" value={draft.amount}
          onChange={event => change('amount', event.target.value)} required /></label>
        <label>Mínimo em produtos (R$)<input inputMode="decimal" value={draft.minimum} onChange={event => change('minimum', event.target.value)} /></label>
        <label>Último dia de uso<input type="date" value={draft.expires} onChange={event => change('expires', event.target.value)} /></label>
      </div>
      {editing ? <p className="muted">Para mudar a conta ou o comportamento deste cupom, crie outro código.</p> : <>
        <OptionPicker label="Restringir por comportamento" value={draft.segment} onChange={value => change('segment', value)}
          options={[{ value: '', label: 'Qualquer comportamento' }, ...segments]} />
        <label>Buscar conta por nome ou ID<input value={query} onChange={event => setQuery(event.target.value)} /></label>
        <OptionPicker label="Restringir a uma conta" value={draft.customerId} onChange={value => change('customerId', value)}
          options={[{ value: '', label: 'Qualquer conta elegível' }, ...accountChoices.map(item => ({ value: item.id, label: item.name + (item.code ? ' · ' + item.code : '') }))]} />
      </>}
      <label className="check"><input type="checkbox" checked={draft.active} onChange={event => change('active', event.target.checked)} /> Cupom ativo</label>
      <div className="row actions">
        <button className="button primary" disabled={busy}>{busy ? 'Salvando…' : editing ? 'Salvar alterações' : 'Cadastrar cupom'}</button>
        {editing && <button type="button" className="button outline" onClick={() => { setDraft(blankCoupon); setEditing(false); }}>Novo cupom</button>}
      </div>
      {feedback && <p className={feedback.error ? 'error' : undefined} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    </form>
  </section>;
}
