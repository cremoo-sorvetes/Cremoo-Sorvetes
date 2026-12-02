import React, { useEffect, useState } from 'react';
import { summarizeDailySales } from './daily-sales.js';
import { money } from './store.js';

export function DailySales({ orders, operations }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  const { today, channels, paymentMethods } = summarizeDailySales(orders, now, operations);

  return <section className="panel daily-sales" aria-labelledby="daily-sales-title">
    <div className="row between daily-sales-heading">
      <h2 id="daily-sales-title">Vendas de hoje por canal</h2>
      <span className="badge">{today}</span>
    </div>
    <table aria-labelledby="daily-sales-title">
      <thead><tr>
        <th scope="col">Pagamento</th>
        <th scope="col">Delivery</th>
        <th scope="col">PDV<small>Recebido</small></th>
      </tr></thead>
      <tbody>{paymentMethods.map(method => <tr key={method}>
        <th scope="row">{method}</th>
        <td>{money(channels.Delivery.payments.get(method) ?? 0)}</td>
        <td>{money(channels.PDV.payments.get(method) ?? 0)}</td>
      </tr>)}</tbody>
      <tfoot>
        <tr><th scope="row">Total do dia</th><td>{money(channels.Delivery.total)}</td><td>{money(channels.PDV.total)}</td></tr>
        <tr><th scope="row">Pedidos</th><td>{channels.Delivery.count}</td><td>{channels.PDV.count}</td></tr>
      </tfoot>
    </table>
    <p className="muted">O delivery inclui os pagamentos online confirmados e os pedidos antigos com pagamento na entrega. O PDV soma vendas concluídas e diferenças de trocas.</p>
  </section>;
}
