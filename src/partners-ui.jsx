import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, CaretDown, CaretRight, ChartLineUp, Copy, CurrencyCircleDollar, CursorClick, Key, LinkSimple, MagnifyingGlass, Users, Wallet } from '@phosphor-icons/react';
import { cloudRequest, supabase } from './cloud-client';
import { parseCash } from './cash-closing.js';
import { partnerAccount } from './partner-program.js';
import { date, money, searchCustomers } from './store';
import { Dialog, Empty, useShop, useShopResource } from './ui';
import { OptionPicker } from './option-picker';
import { CustomerAvatar } from './customer-avatar';
import { ClientProfile } from './client-profile';
import { campaigns } from '../server/marketing.js';
import './partner-dashboard.css';

export const partnerRequest = body => cloudRequest('/api/partners', body);

const pixTypes = { CPF: 'CPF', CNPJ: 'CNPJ', PHONE: 'Telefone (+55)', EMAIL: 'E-mail', EVP: 'Chave aleatória' };
const displayDay = day => day.split('-').reverse().join('/');
const payoutStatus = { requested: 'Agendado', pending: 'Pix em processamento', paid: 'Pago', failed: 'Pix não concluído',
  review: 'Em conciliação' };
const periodOptions = [{ value: '1', label: 'Hoje' }, { value: '7', label: '7 dias' }, { value: '30', label: '30 dias' }];
const payoutLabels = { influencer: 'Comissões', courier: 'Entregas' };
const payoutDate = value => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short',
  timeZone: 'America/Sao_Paulo' }).format(new Date(value));
const clientRoleOptions = [
  { value: '', label: 'Todos os clientes' },
  { value: 'influencer', label: 'Influencers ativos' },
  { value: 'courier', label: 'Entregadores ativos' },
  { value: 'withdrawals', label: 'Saques em aberto' }
];

const openWithdrawal = item => item.provider === 'Mercado Pago' && ['requested', 'pending'].includes(item.state);
const waitingWithdrawal = item => ['requested', 'pending', 'review'].includes(item?.state);

function CopyValue({ label, value, featured = false }) {
  const { tell } = useShop();
  return <div className={featured ? 'partner-share' : 'partner-copy'}>
    {featured && <span className="partner-share-icon"><LinkSimple size={22} aria-hidden="true" /></span>}
    <label>{label}<input spellCheck={false} readOnly value={value} onFocus={event => event.currentTarget.select()} /></label>
    <button className="button outline" type="button" aria-label={featured ? 'Copiar link de divulgação' : undefined} onClick={async () => {
      try { await navigator.clipboard.writeText(value); tell('Copiado.'); }
      catch { tell('Selecione e copie o valor no campo.'); }
    }}>{featured && <Copy size={17} aria-hidden="true" />} Copiar</button>
  </div>;
}

function influencerLink(code) {
  const url = new URL('/', location.origin);
  if (code) url.searchParams.set('ref', code);
  return url.href;
}

function InfluencerHero({ influencer }) {
  return <header className="partner-hero">
    <picture>
      <source media="(max-width: 540px)" srcSet="/art/cliqueaqui/sobremesas-720.webp" />
      <img src="/art/cliqueaqui/sobremesas.webp" alt="" />
    </picture>
    <div className="partner-hero-content">
      <h1 id="courier-heading">Painel do <span>influencer</span></h1>
      {influencer.code && <CopyValue featured label="Seu link de divulgação" value={influencerLink(influencer.code)} />}
    </div>
  </header>;
}

function Performance({ code }) {
  const [period, setPeriod] = useState('1');
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  useShopResource('shop', async active => {
    try {
      const next = await cloudRequest('/api/partners?insights=1');
      if (active()) { setStats(next.totals); setError(''); }
    } catch (failure) { if (active()) setError(failure.message); }
  }, Boolean(code), 30_000);
  const totals = stats?.[period];
  return <section className="panel partner-insights" aria-labelledby="partner-insights-title">
      <header className="partner-insights-head"><h2 id="partner-insights-title">Desempenho</h2>
        <div className="partner-period" role="group" aria-label="Período do desempenho">
          {periodOptions.map(option => <button key={option.value} type="button" aria-pressed={period === option.value}
            aria-label={option.value === '1' ? 'Hoje' : `Últimos ${option.label}`}
            onClick={() => setPeriod(option.value)}>{option.label}</button>)}
        </div>
      </header>
      <dl className="partner-metrics" aria-live="polite">
        <div className="partner-metric-main">
          <dt><span><CurrencyCircleDollar size={21} aria-hidden="true" /></span> Comissões do período</dt>
          <dd>{totals ? money(totals.commission) : '—'}</dd>
        </div>
        <div><dt><span><ChartLineUp size={21} aria-hidden="true" /></span> Faturamento indicado</dt>
          <dd>{totals ? money(totals.revenue) : '—'}</dd>
        </div>
        <div><dt><span><Users size={21} aria-hidden="true" /></span> Clientes que compraram</dt>
          <dd>{totals ? totals.clients.toLocaleString('pt-BR') : '—'}</dd></div>
        <div><dt><span><CursorClick size={21} aria-hidden="true" /></span> Cliques no link</dt>
          <dd>{totals?.clicks == null ? '—' : totals.clicks.toLocaleString('pt-BR')}
            {totals?.clicks === null && <small>Dados indisponíveis</small>}</dd>
        </div>
      </dl>
      {error && <p className="error" role="alert">{error}</p>}
    </section>;
}

function InfluencerSummary({ account }) {
  const { influencer, commissions, commissionTotal } = account;
  return <div className="partner-block">
    {influencer.active && influencer.code && <CopyValue label="Link de divulgação" value={influencerLink(influencer.code)} />}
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
  const [type, setType] = useState(pix?.type ?? 'CPF');
  return <form className="partner-pix-form" onSubmit={async event => {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    setError('');
    setSaving(true);
    try {
      await partnerRequest({ action: 'pix', type, key: fields.get('key') });
      void refresh();
      tell('Chave Pix salva.');
    } catch (failure) { setError(failure.message); }
    finally { setSaving(false); }
  }}>
    <OptionPicker label="Tipo de chave Pix" value={type} onChange={setType} disabled={saving}
      options={Object.entries(pixTypes).map(([value, label]) => ({ value, label }))} />
    <label>Chave Pix<input name="key" key={type} defaultValue={type === pix?.type ? pix.key : ''} maxLength={150} required
      inputMode={type === 'EMAIL' ? 'email' : type === 'PHONE' ? 'tel' : ['CPF', 'CNPJ'].includes(type) ? 'numeric' : 'text'} /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <button className="button primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar chave Pix'}</button>
  </form>;
}

function Withdrawals({ account, roles, refresh, featured = false }) {
  const { tell } = useShop();
  const [busy, setBusy] = useState('');
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const requests = account.withdrawals ?? [];
  return <section className={featured ? 'panel partner-wallet partner-wallet-feature' : 'panel partner-wallet'}>
    <header><span><Wallet size={22} aria-hidden="true" /></span><h2>Saques via Pix</h2></header>
    {roles.map(role => {
      const current = requests.find(item => item.role === role);
      const balance = account.cashout?.[role] ?? 0;
      const inProgress = waitingWithdrawal(current);
      return <div className="partner-withdrawal" key={role}>
        <span>{featured && roles.length === 1 ? 'Saldo disponível' : payoutLabels[role]}<strong>{money(balance)}</strong></span>
        <button className="button primary" type="button" disabled={!account.pix || balance < 100 || inProgress || Boolean(busy)}
          onClick={() => { setError(''); setSelected(role); }}>Solicitar saque{featured && <ArrowUpRight size={17} aria-hidden="true" />}</button>
        {current && <small role="status" className="partner-payout-status">
          <span>{payoutStatus[current.state]}</span><b>{money(current.amount)}</b>
          {current.state === 'requested' && <time dateTime={current.scheduledAt}>{payoutDate(current.scheduledAt)}</time>}</small>}
        {!inProgress && balance > 0 && balance < 100 && <small>Saque mínimo de R$ 1,00.</small>}
      </div>;
    })}
    <details className="partner-pix" open={!account.pix || undefined}>
      <summary>{featured && <Key size={19} aria-hidden="true" />}
        <span>{account.pix ? 'Editar chave Pix' : 'Cadastrar chave Pix'}</span>
        {featured && <CaretDown size={17} className="partner-pix-caret" aria-hidden="true" />}</summary>
      <PixForm pix={account.pix} refresh={refresh} />
    </details>
    {selected && <Dialog title="Solicitar saque via Pix" close={() => { if (!busy) setSelected(''); }}>
      <p><strong>{money(account.cashout?.[selected] ?? 0)}</strong> de {payoutLabels[selected].toLowerCase()} via Pix.</p>
      <p className="muted">Chave {pixTypes[account.pix?.type]} · ••••{account.pix?.key.slice(-4)}</p>
      <p className="muted">O saque entra na fila de domingo às 6h30 (horário de Brasília). A loja pode liberar antes.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary" type="button" disabled={Boolean(busy)} onClick={async () => {
        setBusy(selected);
        setError('');
        try {
          await partnerRequest({ action: 'request-withdrawal', role: selected, amount: account.cashout[selected], pix: account.pix });
          await refresh();
          setSelected('');
          tell('Solicitação de saque registrada.');
        } catch (failure) { setError(failure.message); void refresh(); }
        finally { setBusy(''); }
      }}>{busy ? 'Solicitando…' : 'Confirmar saque'}</button>
    </Dialog>}
  </section>;
}

export function ProfilePartners({ initialAccount, customerId, dashboard = false }) {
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

  if (!account) return null;
  const influencer = (dashboard ? initialAccount?.influencer : account.influencer)?.active;
  const roles = Object.keys(payoutLabels).filter(role => account[role]?.active || account.cashout?.[role] > 0
    || account.withdrawals?.some(item => item.role === role && waitingWithdrawal(item)));
  if (!roles.length || !dashboard && (influencer || account.courier?.active)) return null;
  if (dashboard && influencer) {
    return <div className="partner-dashboard partner-influencer">
      <InfluencerHero influencer={initialAccount.influencer} />
      <div className="partner-overview">
        <Performance code={initialAccount.influencer.code} />
        <Withdrawals account={account} roles={roles} refresh={refresh} featured />
      </div>
    </div>;
  }
  return <div className="partner-dashboard">
    <Withdrawals account={account} roles={roles} refresh={refresh} />
  </div>;
}

function HistoricalPayout({ account, customerId, role }) {
  const { reload } = useShop();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const pending = account.pendingPayouts.find(item => item.role === role);
  if (!pending) return null;
  return <form onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await partnerRequest({ action: 'stone-payout', customerId, role, payoutId: pending.id });
      setNotice({ paid: 'Pix liquidado pela Stone.', pending: 'Pix enviado para processamento. Consulte o status antes de novo pagamento.',
        failed: 'O Pix foi encerrado sem pagamento pela Stone.', sandbox: 'Pix de teste liquidado. O saldo real continua em aberto.' }[result.state]);
    } catch (failure) { setError(failure.message); }
    finally { await reload().catch(() => {}); setBusy(false); }
  }}>
    <h3>Repasse anterior pendente</h3>
    <button className="button outline" disabled={busy}>{busy ? 'Consultando…' : 'Consultar Pix de ' + money(pending.amount)}</button>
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
  const [withdrawalNotice, setWithdrawalNotice] = useState('');
  const influencer = role === 'influencer';
  const due = (influencer ? account?.commissionDue : account?.due) ?? [];
  const dueAmount = due.reduce((sum, item) => sum + item.amount, 0);
  const withdrawal = account?.withdrawals?.find(item => item.role === role);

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
    {withdrawal && <section className="partner-block admin-withdrawal">
      <h3>Saque via Mercado Pago</h3>
      <strong>{money(withdrawal.amount)} · {payoutStatus[withdrawal.state]}</strong>
      {withdrawal.state === 'requested' && <small>Liberação automática em {payoutDate(withdrawal.scheduledAt)}</small>}
      {withdrawal.state === 'review' && <CopyValue label="Referência do saque no Mercado Pago" value={withdrawal.id} />}
      {['requested', 'pending'].includes(withdrawal.state) && <button className="button primary" type="button" disabled={saving}
        onClick={async () => {
          setSaving(true);
          setError('');
          setWithdrawalNotice('');
          try {
            const result = await partnerRequest({ action: 'approve-withdrawal', customerId: customer.id, payoutId: withdrawal.id });
            setWithdrawalNotice(result.state === 'review' ? 'Confira este saque no painel do Mercado Pago antes de realizar outro pagamento.'
              : payoutStatus[result.state]);
          } catch (failure) { setError(failure.message); }
          finally { await reload().catch(() => {}); setSaving(false); }
        }}>{withdrawal.state === 'requested' ? 'Liberar Pix agora' : 'Consultar Pix'}</button>}
      {withdrawalNotice && <p role="status">{withdrawalNotice}</p>}
    </section>}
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
    </div>}
    {profile && dueAmount > 0 && account.pix && !waitingWithdrawal(withdrawal)
      && !account.pendingPayouts.some(item => item.role === role) && <form onSubmit={async event => {
        event.preventDefault();
        if (saving) return;
        const id = payoutId ?? crypto.randomUUID();
        const form = event.currentTarget;
        setPayoutId(id);
        if (await save({ action: 'payout', role, payoutId: id, reference: new FormData(form).get('reference'),
          amount: dueAmount, orderIds: due.map(item => item.orderId) }, 'Pagamento confirmado.')) {
          setPayoutId(null);
          form.reset();
        }
      }}>
        <h3>Registrar Pix realizado no Mercado Pago</h3>
        <label>Referência do comprovante<input name="reference" maxLength={120} required /></label>
        <button className="button outline" disabled={saving}>Registrar pagamento de {money(dueAmount)}</button>
      </form>}
    {profile && <HistoricalPayout account={account} customerId={customer.id} role={role} />}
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
  const pending = (data.courierPayouts ?? []).filter(openWithdrawal);
  const customers = searchCustomers(data.customers, query).filter(item => (!filter
    || (filter === 'withdrawals' ? pending.some(request => request.userId === item.id) : data.partners[item.id]?.[filter]?.active))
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
          onClick={() => setEditing({ id: item.id, role })}>{label}
          {pending.some(request => request.userId === item.id && request.role === role) && <span className="badge">Saque</span>}
        </button>)}</div></td>
      </tr>)}</tbody>
    </table></div>}
    {profile && <ClientProfile key={profile.id} customer={profile} close={() => setProfileId(null)} />}
    {customer && editing && <PartnerRoleEditor key={`${editing.id}:${editing.role}`} customer={customer} role={editing.role} close={() => setEditing(null)} />}
  </>;
}
