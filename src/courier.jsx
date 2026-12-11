import React, { useRef, useState } from 'react';
import { ArrowUpRight, CheckCircle, MapPin, Package, Wallet } from '@phosphor-icons/react';
import { cloudRequest } from './cloud-client';
import { Empty, href, useShop, useShopResource } from './ui';
import { OptionPicker } from './option-picker';
import { brazilDay, deliveryOnRoute, deliveryReady } from './partner-program.js';
import { money } from './store';
import { ProfilePartners } from './partners-ui';
import './courier.css';

const endpoint = '/api/partners';
const dayLabel = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'UTC' });
const timeLabel = new Intl.DateTimeFormat('pt-BR', { timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

function Routes({ order }) {
  const exact = order.location && order.location.accuracy <= 50;
  const destination = exact ? `${order.location.latitude},${order.location.longitude}` : order.routeAddress;
  if (!destination) return <p className="notice">Confirme o destino com a loja. Este pedido não tem endereço disponível.</p>;
  const maps = new URLSearchParams({ api: '1', destination, dir_action: 'navigate', travelmode: 'driving' });
  const waze = new URLSearchParams({ [exact ? 'll' : 'q']: destination, navigate: 'yes' });
  return <>
    <small>{exact ? `Localização do pedido · precisão estimada de ${order.location.accuracy} m`
      : 'Rota pelo endereço. Confira o número ao chegar.'}</small>
    <div className="courier-routes">
      <a className="button outline" href={`https://waze.com/ul?${waze}`} target="_blank" rel="noreferrer">Waze <ArrowUpRight size={15} aria-hidden="true" /></a>
      <a className="button outline" href={`https://www.google.com/maps/dir/?${maps}`} target="_blank" rel="noreferrer">Google Maps <ArrowUpRight size={15} aria-hidden="true" /></a>
    </div>
  </>;
}

function DeliveryTask({ order, confirm }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locking = useRef(false);
  const collecting = order.status === deliveryReady;
  const canConfirm = collecting || order.status === deliveryOnRoute;
  async function submit(event) {
    event.preventDefault();
    if (locking.current) return;
    locking.current = true;
    setBusy(true);
    setError('');
    try { await confirm(order.id, collecting, code); }
    catch (failure) { setError(failure.message); }
    finally { locking.current = false; setBusy(false); }
  }
  return <article className="panel courier-task">
    <h3>Pedido #{order.id}</h3>
    {canConfirm ? <>
      <div className="courier-destination"><MapPin size={20} aria-hidden="true" /><div>
        {order.name && <b>{order.name}</b>}
        {order.address && <p>{order.address}</p>}
      </div></div>
      <Routes order={order} />
      <form onSubmit={submit}>
        <label>{collecting ? 'Código de coleta' : 'Código do cliente'}
          <input type="text" inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" value={code} required
            onChange={event => { setCode(event.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }} />
        </label>
        <small>{collecting ? 'Use os seis dígitos impressos na via de coleta.' : 'Peça o código ao cliente ao entregar o pedido.'}</small>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button primary" disabled={busy || code.length !== 6}>
          {busy ? 'Confirmando…' : collecting ? 'Confirmar coleta' : 'Concluir entrega'}
        </button>
      </form>
    </> : <small>{order.status} · {timeLabel.format(new Date(order.created))}</small>}
  </article>;
}

function CourierBoard() {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  const [selectedDay, setSelectedDay] = useState('');
  const [message, setMessage] = useState('');
  function apply(next) {
    setSnapshot(current => !current || next.revision >= current.revision ? next : current);
  }
  useShopResource('shop', async active => {
    try {
      const next = await cloudRequest(endpoint + '?courier=1');
      if (active()) { apply(next); setError(''); }
    } catch (failure) { if (active()) setError(failure.message); }
  }, true, 8000);

  async function confirm(orderId, pickup, code) {
    const next = await cloudRequest(endpoint, { orderId, code, action: pickup ? 'courier-pickup' : 'courier-deliver' });
    apply(next);
    setMessage(pickup ? 'Coleta confirmada. Confira a rota antes de sair.' : 'Entrega concluída. Seu saldo foi atualizado.');
  }

  if (!snapshot) return <p role={error ? 'alert' : 'status'}>{error || 'Carregando suas entregas…'}</p>;
  if (!snapshot.active) return <Empty>A função de entregador está desativada.</Empty>;
  const { orders, today, deliveries, balance } = snapshot;
  const days = [...new Set(deliveries.map(item => brazilDay(item.deliveredAt)))].filter(day => day !== today).sort().reverse();
  const day = days.includes(selectedDay) ? selectedDay : today;
  const doneToday = deliveries.filter(item => brazilDay(item.deliveredAt) === today).length;
  const completed = deliveries.filter(item => brazilDay(item.deliveredAt) === day)
    .sort((a, b) => Date.parse(b.deliveredAt) - Date.parse(a.deliveredAt));
  const sections = [
    ['Em rota', orders.filter(order => order.status === deliveryOnRoute)],
    ['Prontos para coleta', orders.filter(order => order.status === deliveryReady)],
    ['Em preparação', orders.filter(order => order.status !== deliveryReady && order.status !== deliveryOnRoute)]
  ];

  return <>
    <dl className="courier-metrics">
      <div><dt><CheckCircle size={20} aria-hidden="true" /> Entregas hoje</dt><dd>{doneToday}</dd></div>
      <div><dt><Wallet size={20} aria-hidden="true" /> Saldo a receber</dt><dd>{money(balance)}</dd></div>
    </dl>
    {message && <p className="courier-feedback" role="status">{message}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {sections.filter(([, tasks]) => tasks.length).map(([label, tasks]) => <section className="courier-section" key={label}>
      <h2>{label} <small>{tasks.length}</small></h2>
      <div className="courier-task-list">{tasks.map(order => <DeliveryTask key={`${order.id}:${order.status}`} order={order} confirm={confirm} />)}</div>
    </section>)}
    {!orders.length && <Empty>Nenhum pedido vinculado para coleta ou entrega.</Empty>}
    <section className="panel courier-history">
      <div className="courier-history-header"><h2>Entregas concluídas</h2>
        <OptionPicker label="Dia das entregas" value={day} onChange={setSelectedDay}
          options={[{ value: today, label: 'Hoje · ' + dayLabel.format(new Date(today + 'T12:00:00Z')) },
            ...days.map(value => ({ value, label: dayLabel.format(new Date(value + 'T12:00:00Z')) }))]} />
      </div>
      {completed.length ? <ul className="plain-list">{completed.map(item => <li key={item.orderId}>
        <Package size={21} aria-hidden="true" /><span><b>Pedido #{item.orderId}</b><small>{timeLabel.format(new Date(item.deliveredAt))} · {item.paidAt ? 'Repassado' : 'A receber'}</small></span>
        <strong>{money(item.amount)}</strong>
      </li>)}</ul> : <p className="muted">Nenhuma entrega concluída neste dia.</p>}
    </section>
  </>;
}

export function Courier() {
  const { data, customer } = useShop();
  const courier = data.myPartner?.courier?.active;
  const influencer = data.myPartner?.influencer?.active;
  return <section className={influencer ? 'courier-page creator-page' : 'courier-page'} aria-labelledby="courier-heading">
    {!influencer && <h1 id="courier-heading">Minhas entregas</h1>}
    {courier && !influencer && <CourierBoard key={customer?.id ?? data.session} />}
    {(influencer || courier) && customer && <ProfilePartners key={customer.id}
      initialAccount={data.myPartner} customerId={customer.id} dashboard />}
    {courier && influencer && <section className="courier-section" aria-labelledby="creator-courier-heading">
      <h2 id="creator-courier-heading">Minhas entregas</h2>
      <CourierBoard key={customer?.id ?? data.session} />
    </section>}
    {!influencer && !courier && <div className="panel"><p>Nenhuma função ativa nesta conta.</p>
        <a href={href('delivery')} className="button outline">Voltar ao cardápio</a></div>}
  </section>;
}
