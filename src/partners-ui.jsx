import React, { useCallback, useEffect, useState } from 'react';
import { CaretRight, MagnifyingGlass } from '@phosphor-icons/react';
import { cloudRequest, supabase } from './cloud-client';
import { parseCash } from './cash-closing.js';
import { partnerAccount } from './partner-program.js';
import { date, money, searchCustomers } from './store';
import { Dialog, Empty, useShop } from './ui';
import { OptionPicker } from './option-picker';
import { CustomerAvatar } from './customer-avatar';
import { ClientProfile } from './client-profile';
import { campaigns } from '../server/marketing.js';

export const partnerRequest = body => cloudRequest('/api/partners', body);

const pixTypes = { CPF: 'CPF', CNPJ: 'CNPJ', PHONE: 'Telefone (+55)', EMAIL: 'E-mail', EVP: 'Chave aleatória' };
const displayDay = day => day.split('-').reverse().join('/');
const clientRoleOptions = [
  { value: '', label: 'Todos os clientes' },
  { value: 'influencer', label: 'Influencers ativos' },
  { value: 'courier', label: 'Entregadores ativos' }
];

function CopyValue({ label, value }) {
  const { tell } = useShop();
  return <div className="partner-copy">
    <label>{label}<input readOnly value={value} onFocus={event => event.currentTarget.select()} /></label>
    <button className="button outline" type="button" onClick={async () => {
      try { await navigator.clipboard.writeText(value); tell('Copiado.'); }
      catch { tell('Selecione e copie o valor no campo.'); }
    }}>Copiar</button>
  </div>;
}

function InfluencerSummary({ account }) {
  const { influencer, commissions, commissionTotal } = account;
  const url = new URL('/', location.origin);
  if (influencer.code) url.searchParams.set('ref', influencer.code);
  return <div className="partner-block">
    {influencer.active && influencer.code && <CopyValue label="Link de divulgação" value={url.href} />}
    {influencer.mode && <p className="muted">{influencer.mode === 'fixed' ? money(influencer.value) : `${(influencer.value / 100).toLocaleString('pt-BR')}%`} por venda confirmada</p>}
    <div className="row between"><b>Comissões acumuladas</b><strong>{money(commissionTotal)}</strong></div>
    {!commissions.length ? <small>Nenhuma venda paga pelo link.</small>
      : <ul className="plain-list partner-list">{commissions.map(item => <li className="row between" key={item.orderId}>
        <span>Pedido #{item.orderId}<small>{item.paidAt ? 'Pago em ' + date(item.paidAt) : date(item.created)}</small></span><b>{money(item.amount)}</b>
      </li>)}</ul>}
  </div>;
}

function CourierSummary({ account }) {
  return <div className="partner-block">
    <div className="partner-balances">
      <div><small>A pagar</small><b>{money(account.dueTotal)}</b></div>
      <div><small>Próximo domingo</small><b>{money(account.upcomingTotal)}</b></div>
      <div><small>Já recebido</small><b>{money(account.paidTotal)}</b></div>
    </div>
    <h3>Histórico de entregas</h3>
    {!account.deliveries.length ? <small>Nenhuma entrega concluída.</small>
      : <ul className="plain-list partner-list">{account.deliveries.map(item => <li className="row between" key={item.orderId}>
        <span>Pedido #{item.orderId}<small>{date(item.deliveredAt)}</small>
          <small>{item.paidAt ? `Pago em ${date(item.paidAt)}` : `Repasse em ${displayDay(item.dueDate)}`}</small></span>
        <b>{money(item.amount)}</b>
      </li>)}</ul>}
  </div>;
}

function PixForm({ pix, refresh }) {
  const { tell } = useShop();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  return <form className="partner-block" onSubmit={async event => {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    setError('');
    setSaving(true);
    try {
      await partnerRequest({ action: 'pix', type: fields.get('type'), key: fields.get('key') });
      await refresh();
      tell('Chave Pix salva.');
    } catch (failure) { setError(failure.message); }
    finally { setSaving(false); }
  }}>
    <label>Tipo de chave Pix<select name="type" defaultValue={pix?.type ?? 'CPF'}>
      {Object.entries(pixTypes).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
    </select></label>
    <label>Chave Pix<input name="key" defaultValue={pix?.key ?? ''} maxLength={150} required /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <button className="button primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar chave Pix'}</button>
  </form>;
}

export function ProfilePartners({ initialAccount, customerId }) {
  const { subscribeShopChanges } = useShop();
  const [snapshot, setSnapshot] = useState(null);
  const account = snapshot?.customerId === customerId ? snapshot.account : initialAccount;
  const topic = snapshot?.customerId === customerId ? snapshot.topic : null;
  const refresh = useCallback(async () => {
    try {
      const next = await partnerRequest();
      setSnapshot(current => current?.customerId === customerId && current.revision > next.revision
        ? current : { ...next, customerId });
    } catch { /* Uma falha de rede não muda os cargos conhecidos. */ }
  }, [customerId]);

  useEffect(() => {
    if (!supabase || !customerId) return;
    let connected = false;
    let checkedAt = 0;
    const sync = () => {
      checkedAt = Date.now();
      void refresh();
    };
    const channel = topic && supabase.channel(topic)
      .on('broadcast', { event: 'changed' }, sync)
      .subscribe(status => {
        connected = status === 'SUBSCRIBED';
        if (connected) sync();
      });
    if (!topic) sync();
    const unsubscribe = subscribeShopChanges('shop', sync);
    const fallback = window.setInterval(() => {
      if (!connected || Date.now() - checkedAt >= 8000) sync();
    }, 2500);
    return () => {
      window.clearInterval(fallback);
      unsubscribe();
      if (channel) void supabase.removeChannel(channel);
    };
  }, [customerId, refresh, topic, subscribeShopChanges]);

  const influencer = account?.influencer?.active;
  const courier = account?.courier?.active;
  const pendingPayout = account && account.dueTotal + account.upcomingTotal > 0;
  if (!influencer && !courier && !pendingPayout) return null;
  return <div className="profile-partners">
    {influencer && <section className="partner-block"><h2>Influencer</h2><InfluencerSummary account={account} />
      {!courier && !pendingPayout && <PixForm pix={account.pix} refresh={refresh} />}
    </section>}
    {(courier || pendingPayout) && <section className="partner-block">
      <h2>{courier ? 'Entregas e repasses' : 'Repasses pendentes'}</h2>
      <PixForm pix={account.pix} refresh={refresh} /><CourierSummary account={account} />
    </section>}
  </div>;
}

function StonePayout({ account, customerId, role }) {
  const { reload } = useShop();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(null);
  const pending = account.pendingPayouts.find(item => item.role === role);
  const amount = pending?.amount ?? (role === 'courier' ? account.dueTotal
    : account.commissionDue.reduce((sum, item) => sum + item.amount, 0));
  if (!pending && (!amount || !account.pix)) return null;
  return <form onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    const id = pending?.id ?? attempt ?? crypto.randomUUID();
    setBusy(true);
    setError('');
    setNotice('');
    setAttempt(id);
    try {
      const result = await partnerRequest({ action: 'stone-payout', customerId, role, payoutId: id, amount, confirm: !pending });
      if (result.state !== 'pending') setAttempt(null);
      setNotice({ paid: 'Pix liquidado pela Stone.', pending: 'Pix enviado para processamento. Consulte o status antes de novo pagamento.',
        failed: 'O Pix foi encerrado sem pagamento pela Stone.', sandbox: 'Pix de teste liquidado. O saldo real continua em aberto.' }[result.state]);
    } catch (failure) { setError(failure.message); }
    finally { await reload().catch(() => {}); setBusy(false); }
  }}>
    <h3>Repasse por Pix Stone</h3>
    {!pending && <label className="check"><input type="checkbox" required /> Confirmo o repasse de {money(amount)} para a chave Pix cadastrada</label>}
    <button className="button outline" disabled={busy}>{busy ? 'Consultando…' : pending ? 'Consultar Pix de ' + money(amount) : 'Enviar Pix de ' + money(amount)}</button>
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </form>;
}

function PartnerRoleEditor({ customer, role, close }) {
  const { data, reload, tell } = useShop();
  const account = partnerAccount(data, customer.id);
  const profile = account?.[role];
  const [active, setActive] = useState(profile?.active ?? true);
  const [mode, setMode] = useState(profile?.mode ?? 'fixed');
  const [value, setValue] = useState(profile?.value == null ? '' : (profile.value / 100).toFixed(2).replace('.', ','));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [payoutId, setPayoutId] = useState(null);
  const influencer = role === 'influencer';

  async function save(body, message) {
    setSaving(true);
    setError('');
    try {
      await partnerRequest({ ...body, customerId: customer.id });
      await reload();
      tell(message);
      return true;
    } catch (failure) { setError(failure.message); return false; }
    finally { setSaving(false); }
  }

  return <Dialog title={`${influencer ? 'Influencer' : 'Entregador'} · ${customer.name}`} close={close}>
    <form onSubmit={event => {
      event.preventDefault();
      if (!saving) void save({ action: 'configure', role, active, mode, value: parseCash(value) }, 'Cargo atualizado.');
    }}>
      <label className="check"><input type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} /> Cargo ativo</label>
      {influencer && active && <div className="form-grid">
        <label>Comissão<select value={mode} onChange={event => setMode(event.target.value)}>
          <option value="fixed">Valor fixo por venda</option><option value="percent">Porcentagem da venda</option>
        </select></label>
        <label>{mode === 'fixed' ? 'Valor em reais' : 'Percentual (%)'}<input required value={value}
          inputMode="decimal" onChange={event => setValue(event.target.value)} /></label>
      </div>}
      <button className="button primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar cargo'}</button>
    </form>
    {influencer && profile && <>
      <InfluencerSummary account={account} />
      {account.pix ? <CopyValue label={`Chave Pix · ${pixTypes[account.pix.type]}`} value={account.pix.key} />
        : <p className="notice">O influencer precisa cadastrar sua chave Pix no perfil.</p>}
    </>}
    {!influencer && profile && <div className="partner-block">
      <p className="muted">Cada entrega concluída usa a taxa registrada no pedido. O repasse vence no domingo seguinte.</p>
      {account.pix ? <CopyValue label={`Chave Pix · ${pixTypes[account.pix.type]}`} value={account.pix.key} />
        : <p className="notice">O entregador ainda precisa cadastrar sua chave Pix no perfil.</p>}
      <CourierSummary account={account} />
      {account.dueTotal > 0 && account.pix && !account.pendingPayouts.some(item => item.role === 'courier') && <form onSubmit={async event => {
        event.preventDefault();
        if (saving) return;
        const id = payoutId ?? crypto.randomUUID();
        const form = event.currentTarget;
        setPayoutId(id);
        if (await save({ action: 'payout', payoutId: id, reference: new FormData(form).get('reference'),
          amount: account.dueTotal, orderIds: account.due.map(item => item.orderId) }, 'Pagamento confirmado.')) {
          setPayoutId(null);
          form.reset();
        }
      }}>
        <h3>Registrar Pix realizado fora do sistema</h3>
        <label>Referência do comprovante<input name="reference" maxLength={120} required /></label>
        <button className="button outline" disabled={saving}>Registrar pagamento de {money(account.dueTotal)}</button>
      </form>}
    </div>}
    {profile && <StonePayout account={account} customerId={customer.id} role={role} />}
    {error && <p className="error" role="alert">{error}</p>}
  </Dialog>;
}

export function Clients() {
  const { data } = useShop();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [segment, setSegment] = useState('');
  const [editing, setEditing] = useState(null);
  const [profileId, setProfileId] = useState(null);
  const customers = searchCustomers(data.customers, query).filter(item => (!filter || data.partners[item.id]?.[filter]?.active)
    && (!segment || item.segment === segment));
  const customer = data.customers.find(item => item.id === editing?.id);
  const profile = data.customers.find(item => item.id === profileId);
  return <>
    <div className="section-heading"><h1>Clientes</h1></div>
    <div className="filter-row client-filters"><label className="search"><MagnifyingGlass size={20} />
      <input placeholder="Nome ou ID do cliente" aria-label="Buscar cliente por nome ou ID" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <OptionPicker label="Filtrar por cargo" value={filter} onChange={setFilter} options={clientRoleOptions} hideLabel className="client-role-picker" />
      <OptionPicker label="Filtrar por comportamento" value={segment} onChange={setSegment} options={[
        { value: '', label: 'Todos os comportamentos' }, ...Object.entries(campaigns).map(([value, info]) => ({ value, label: info.label }))
      ]} hideLabel className="client-role-picker" />
    </div>
    {!customers.length ? <Empty>Nenhum cliente encontrado.</Empty> : <div className="table-wrap"><table>
      <thead><tr><th scope="col">Cliente</th><th scope="col">ID</th><th scope="col">Comportamento</th><th scope="col">Produto mais pedido</th>
        <th scope="col">Último celular no delivery</th><th scope="col">Cargos</th></tr></thead>
      <tbody>{customers.map(item => <tr key={item.id}><td><button className="client-identity client-profile-trigger" type="button"
        aria-label={`Ver perfil de ${item.name}`} aria-haspopup="dialog" onClick={() => setProfileId(item.id)}>
        <CustomerAvatar customer={item} staff decorative />
        <span><b>{item.name}</b><small>{item.email}</small></span>
        <CaretRight size={16} aria-hidden="true" />
      </button></td><td>{item.code ?? '—'}</td>
        <td>{item.segment ? <span className="badge">{campaigns[item.segment]?.label}</span> : '—'}</td>
        <td>{item.mostOrdered || '—'}</td><td>{item.device || 'Não informado'}</td>
        <td><div className="row actions">{Object.entries({ influencer: 'Influencer', courier: 'Entregador' }).map(([role, label]) => <button
          type="button" key={role} className={data.partners[item.id]?.[role]?.active ? 'button primary' : 'button outline'}
          aria-label={`${label} de ${item.name}`}
          onClick={() => setEditing({ id: item.id, role })}>{label}</button>)}</div></td>
      </tr>)}</tbody>
    </table></div>}
    {profile && <ClientProfile key={profile.id} customer={profile} close={() => setProfileId(null)} />}
    {customer && editing && <PartnerRoleEditor key={`${editing.id}:${editing.role}`} customer={customer} role={editing.role} close={() => setEditing(null)} />}
  </>;
}
