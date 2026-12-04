import React, { useEffect, useState } from 'react';
import { awaitingDeliveryPayment } from './store';
import { useShop } from './ui';
import { cloudRequest } from './cloud-client';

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
            if (active && ['paid', 'cancelled', 'expired', 'failed'].includes(payment.state)) await reload();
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
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const payment = order.onlinePayment;

  async function run(action) {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const result = await requestDeliveryPayment(action, order);
      await reload();
      if (result.state === 'pending' || result.state === 'starting') setMessage('O gateway ainda está aguardando confirmação.');
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  if (!awaitingDeliveryPayment(order)) {
    const label = { paid: 'Pagamento confirmado', cancelled: 'Pagamento cancelado', expired: 'Pagamento expirado', failed: 'Não foi possível abrir a cobrança. Refaça o pedido.' }[payment.state];
    return <p className="muted">{label}{payment.mode === 'sandbox' && ' · Ambiente de testes'}</p>;
  }
  return <div className="delivery-payment-actions" aria-busy={busy}>
    <p>{payment.mode === 'sandbox' ? 'Ambiente de testes · ' : ''}O pedido segue para a loja após a confirmação do pagamento.</p>
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p className="muted" role="status">{message}</p>}
    <div className="row actions">
      {payment.url && <a className="button primary" href={payment.url} target={payment.provider === 'stone' ? '_blank' : undefined}
        rel="noopener noreferrer">Abrir checkout de pagamento</a>}
      <button type="button" className="button outline" disabled={busy} onClick={() => run(payment.state === 'new' ? 'start' : 'status')}>
        {busy ? 'Consultando…' : payment.state === 'new' ? 'Abrir pagamento' : 'Consultar pagamento'}
      </button>
      <button type="button" className="button outline" disabled={busy} onClick={() => run('cancel')}>Cancelar pagamento</button>
    </div>
  </div>;
}
