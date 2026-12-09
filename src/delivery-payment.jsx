import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Clock, LockKey } from '@phosphor-icons/react';
import { awaitingDeliveryPayment, money } from './store';
import { useShop } from './ui';
import { cloudRequest } from './cloud-client';
import { deliveryPaymentLink, openDeliveryCheckout } from './delivery-payment.js';

const deadlineTime = new Intl.DateTimeFormat('pt-BR', { timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const finalStates = ['paid', 'cancelled', 'expired', 'failed'];

export function requestDeliveryPayment(action, order) {
  return cloudRequest('/api/delivery-payment/' + action, { id: order.onlinePayment.id });
}

export function DeliveryPaymentSync() {
  const { data, reload } = useShop();
  const pending = data.orders.filter(order => awaitingDeliveryPayment(order) && order.onlinePayment?.state !== 'new');
  const ids = pending.map(order => order.onlinePayment.id).join(',');

  useEffect(() => {
    if (!ids) return;
    let active = true;
    let busy = false;
    async function refresh() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        for (const id of ids.split(',')) {
          if (!active) break;
          try {
            const payment = await requestDeliveryPayment('status', { onlinePayment: { id } });
            if (active && finalStates.includes(payment.state)) await reload();
          } catch { /* Mantém o pedido pendente enquanto a confirmação estiver indisponível. */ }
        }
      } finally { busy = false; }
    }
    refresh();
    const timer = window.setInterval(refresh, 20_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [ids, reload]);
  return null;
}

export function DeliveryPaymentActions({ order }) {
  const { reload } = useShop();
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [linkExpired, setLinkExpired] = useState(false);
  const lock = useRef(false);
  const payment = order.onlinePayment;
  const current = result && result.id === payment.id && !finalStates.includes(payment.state) ? result : payment;
  const link = !linkExpired && deliveryPaymentLink(current);
  const expiresAt = Date.parse(current.expiresAt);
  const gateway = current.provider === 'stone' ? 'checkout anterior' : 'Mercado Pago';

  useEffect(() => {
    setLinkExpired(false);
    if (!Number.isFinite(expiresAt)) return;
    const timer = setTimeout(() => setLinkExpired(true), Math.max(0, expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [expiresAt]);

  async function run(action) {
    if (lock.current) return;
    lock.current = true;
    setBusy(action);
    setMessage('');
    setError('');
    try {
      const next = await requestDeliveryPayment(action, order);
      setResult(next);
      if (action === 'start' && openDeliveryCheckout(next)) return;
      await reload();
      if (next.state === 'starting') setMessage('O link está sendo preparado. Toque em Pagar novamente em instantes.');
      else if (next.state === 'pending') setMessage('O pagamento ainda aguarda confirmação.');
    } catch (failure) { setError(failure.message); }
    finally { lock.current = false; setBusy(''); }
  }

  if (!awaitingDeliveryPayment(order) || finalStates.includes(current.state)) {
    const label = { paid: 'Pagamento confirmado', cancelled: 'Pagamento cancelado', expired: 'O prazo do pagamento terminou. Refaça o pedido para comprar novamente.', failed: 'A cobrança não foi concluída. Refaça o pedido para tentar novamente.' }[current.state];
    return <p className="muted">{label}{current.mode === 'sandbox' && ' · Ambiente de testes'}</p>;
  }
  const canStart = ['new', 'starting'].includes(current.state);
  return <div className="delivery-payment-actions" aria-busy={Boolean(busy)}>
    {current.mode === 'sandbox' && <span className="badge">Ambiente de testes</span>}
    <p><Clock size={18} aria-hidden="true" />{link && Number.isFinite(expiresAt)
      ? <>Link disponível até <time dateTime={current.expiresAt}>{deadlineTime.format(expiresAt)}</time> (Brasília).</>
      : 'A loja começa o preparo assim que o pagamento for aprovado.'}</p>
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p className="muted" role="status">{message}</p>}
    {link ? <a className="button primary full" href={link}>Pagar {money(order.total)} no {gateway} <ArrowRight size={19} aria-hidden="true" /></a>
      : <button type="button" className="button primary full" disabled={Boolean(busy)} onClick={() => run(canStart ? 'start' : 'status')}>
        {busy === 'start' ? 'Abrindo o checkout…' : busy === 'status' ? 'Consultando…' : canStart ? `Pagar ${money(order.total)} no ${gateway}` : 'Verificar pagamento'}
      </button>}
    <small><LockKey size={15} aria-hidden="true" /> {order.method} · {gateway}</small>
    <details className="payment-order-options"><summary>Opções de pagamento</summary>
      {link && <button type="button" className="button outline" disabled={Boolean(busy)} onClick={() => run('status')}>Já paguei, verificar</button>}
      <button type="button" className="button outline" disabled={Boolean(busy)} onClick={() => run('cancel')}>Cancelar pagamento</button>
    </details>
  </div>;
}
