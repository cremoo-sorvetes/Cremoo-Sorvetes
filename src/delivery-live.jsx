import React, { useEffect, useState } from 'react';
import { CreditCard, MapPin, Pulse, ShoppingBag, Users } from '@phosphor-icons/react';
import { cloudRequest, supabase } from './cloud-client';
import { money } from './store';
import './delivery-live.css';

const clock = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', timeStyle: 'medium' });
const dayLabel = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' });
const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const number = new Intl.NumberFormat('pt-BR');
const stages = [['sessions', 'Acessos'], ['opened', 'App aberto'], ['cart', 'Sacola com itens'], ['checkout', 'No checkout'], ['converted', 'Pagaram']];
const trafficLabels = { human: 'Humanos prováveis', bot: 'Bots identificados', unknown: 'Não identificados' };
const activityText = {
  visit: 'Novo acesso', opened: 'App aberto', cart: 'Produto na sacola', checkout: 'Checkout aberto', method: 'Forma selecionada',
  new: 'Pedido enviado para pagamento', starting: 'Preparando cobrança', pending: 'Aguardando pagamento',
  paid: 'Pagamento confirmado', failed: 'Pagamento recusado', cancelled: 'Pagamento cancelado', expired: 'Pagamento expirado'
};

function DeliveryCities({ cities }) {
  return <section className="delivery-live-cities" aria-labelledby="delivery-live-cities-title">
    <h3 id="delivery-live-cities-title"><MapPin size={19} aria-hidden="true" /> Cidades com mais acessos</h3>
    <small>Sessões iniciadas hoje · localização aproximada</small>
    {cities.length ? <ol>{cities.map(({ city, region, country, sessions, traffic }) => {
      const place = country === 'BR' ? region : [region, country].filter(Boolean).join(', ');
      return <li key={JSON.stringify([city, region, country])}>
        <div><span>{city}{place && <small> · {place}</small>}</span><b>{number.format(sessions)} {sessions === 1 ? 'acesso' : 'acessos'}</b></div>
        <div className="delivery-live-track" aria-hidden="true"><i style={{ width: `${100 * sessions / cities[0].sessions}%` }} /></div>
        {traffic && <div className="delivery-city-traffic">
          {Object.entries(trafficLabels).filter(([key]) => traffic[key] > 0).map(([key, label]) =>
            <small key={key}>{number.format(traffic[key])} {label.toLocaleLowerCase('pt-BR')}</small>)}
        </div>}
      </li>;
    })}</ol> : <p className="muted">Nenhuma cidade identificada hoje.</p>}
  </section>;
}

function DeliveryTraffic({ traffic }) {
  return <section className="delivery-traffic" aria-labelledby="delivery-traffic-title">
    <h3 id="delivery-traffic-title">Tipos de acesso</h3>
    <dl>{Object.entries(trafficLabels).map(([key, label]) => <div key={key} data-traffic={key}>
      <dt>{label}</dt><dd>{number.format(traffic[key])}</dd>
    </div>)}</dl>
    <small>O funil exclui bots identificados. Visitas sem sinais suficientes ficam como não identificadas.</small>
  </section>;
}

export function DeliveryLive() {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let alive = true;
    let reading = false;
    let dirty = false;
    let scheduled;
    let expiryTimer;
    let dayTimer;

    function schedule() {
      if (!alive || document.hidden) return;
      if (reading) { dirty = true; return; }
      scheduled ??= setTimeout(refresh, 1500);
    }

    async function refresh() {
      clearTimeout(scheduled);
      scheduled = undefined;
      if (!alive || document.hidden) return;
      if (reading) { dirty = true; return; }
      reading = true;
      try {
        const next = await cloudRequest('/api/delivery-activity');
        if (alive) {
          setSnapshot(next);
          setError('');
          clearTimeout(expiryTimer);
          clearTimeout(dayTimer);
          const remainingDay = Date.parse(next.nextDayAt) - Date.parse(next.asOf);
          if (Number.isFinite(remainingDay)) dayTimer = setTimeout(() => {
            setSnapshot(current => current?.day === next.day ? null : current);
            void refresh();
          }, Math.max(100, remainingDay + 100));
          if (next.presenceExpiresAt) {
            const remaining = Date.parse(next.presenceExpiresAt) - Date.parse(next.asOf);
            expiryTimer = setTimeout(refresh, Math.max(100, remaining + 100));
          }
        }
      } catch (failure) {
        if (alive) setError(failure.message);
      } finally {
        reading = false;
        if (dirty) { dirty = false; schedule(); }
      }
    }

    void refresh();
    const channel = supabase?.channel(`delivery-live-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cremoo_delivery_visits' }, schedule)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'cremoo_delivery_visits' }, schedule)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cremoo_delivery_attempts' }, schedule)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'cremoo_delivery_attempts' }, schedule)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'cremoo_delivery_presence' }, schedule)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'cremoo_delivery_presence' }, schedule)
      .subscribe(status => {
        if (alive) setConnected(status === 'SUBSCRIBED');
        if (status === 'SUBSCRIBED') schedule();
      });
    const heartbeat = setInterval(refresh, 15_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      alive = false;
      clearTimeout(scheduled);
      clearTimeout(expiryTimer);
      clearTimeout(dayTimer);
      clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', refresh);
      if (channel) void supabase.removeChannel(channel);
    };
  }, []);

  const conversion = snapshot?.sessions ? snapshot.converted / snapshot.sessions : 0;
  const status = error ? 'Atualização indisponível' : !snapshot ? 'Conectando' : connected ? 'Ao vivo' : 'Atualização a cada 15 s';
  return <section className="panel delivery-live" aria-labelledby="delivery-live-title">
    <header className="delivery-live-heading">
      <div><h2 id="delivery-live-title">Delivery em tempo real</h2><p className="muted">Acessos, compras e pagamentos {snapshot ? `de ${dayLabel.format(new Date(snapshot.asOf))}` : 'de hoje'} · horário de Brasília</p></div>
      <span className="delivery-live-badge" data-live={Boolean(snapshot && connected && !error)}><i aria-hidden="true" />{status}</span>
    </header>
    {!snapshot ? <p className="muted" role="status">{error || 'Carregando atividade do delivery…'}</p> : <>
      <div className="delivery-live-grid">
        <section className="delivery-live-funnel" aria-labelledby="delivery-live-funnel-title">
          <div className="delivery-live-kpis">
            <div><span><Users aria-hidden="true" size={19} /> Sessões ativas</span><strong>{snapshot.active}</strong><small>Com o delivery visível agora</small></div>
            <div><span><ShoppingBag aria-hidden="true" size={18} /> Conversão do dia</span><strong>{percent.format(conversion)}</strong><small>{snapshot.converted} de {snapshot.sessions} sessões pagaram</small></div>
          </div>
          {snapshot.traffic && <DeliveryTraffic traffic={snapshot.traffic} />}
          <h3 id="delivery-live-funnel-title">Funil de compra</h3>
          <ol>{stages.map(([key, name], index) => {
            const share = snapshot.sessions ? snapshot[key] / snapshot.sessions : 0;
            const previous = index > 0 && snapshot[stages[index - 1][0]];
            return <li key={key}>
              <div><span>{name}</span><b>{snapshot[key]}</b></div>
              <div className="delivery-live-track" aria-hidden="true"><i style={{ width: `${share * 100}%` }} /></div>
              <small>{index === 0 ? 'Sessões do dia sem bots identificados' : previous ? percent.format(snapshot[key] / previous) + ' da etapa anterior' : '—'}</small>
            </li>;
          })}</ol>
        </section>
        <div className="delivery-live-side">
          <DeliveryCities cities={snapshot.cities ?? []} />
          <section aria-labelledby="delivery-live-payments-title">
            <h3 id="delivery-live-payments-title"><CreditCard size={19} aria-hidden="true" /> Pagamentos por forma</h3>
            <div className="delivery-live-methods">{snapshot.payments.map(payment => <article key={payment.method}>
              <div><h4>{payment.method}</h4><strong>{money(payment.amount)}</strong></div>
              <dl>{[['selected', 'Selecionaram'], ['pending', 'Aguardando'], ['confirmed', 'Confirmados'], ['failed', 'Não concluídos']].map(([key, label]) =>
                <div key={key}><dt>{label}</dt><dd>{payment[key]}</dd></div>)}</dl>
            </article>)}</div>
          </section>
          <section aria-labelledby="delivery-live-stream-title">
            <h3 id="delivery-live-stream-title"><Pulse size={20} aria-hidden="true" /> Atividade da última hora</h3>
            {snapshot.activity.length ? <ol className="delivery-live-stream">{snapshot.activity.map((item, index) => <li key={`${item.at}-${item.kind}-${item.order_id || index}`}>
              <time dateTime={item.at}>{clock.format(new Date(item.at))}</time>
              <div><b>{activityText[item.kind]}</b>{item.trafficType && <small>{trafficLabels[item.trafficType]}</small>}{item.method && <small>{item.order_id && `#${item.order_id} · `}{item.method}</small>}</div>
              {item.kind === 'paid' && <strong>{money(item.amount)}</strong>}
            </li>)}</ol> : <p className="muted">Nenhuma atividade registrada na última hora.</p>}
          </section>
        </div>
      </div>
      <small className="delivery-live-updated">Atualizado às {clock.format(new Date(snapshot.asOf))}</small>
    </>}
  </section>;
}
