import React, { lazy, Suspense, useState } from 'react';
import { ClipboardText, Ticket, TrendUp, Wallet } from '@phosphor-icons/react';
import { date, exportCsv, money, visibleToStore } from './store';
import { Empty, href, useShop } from './ui';
import { DailySales } from './daily-sales.jsx';
import { ProductProfit } from './product-profit';

const DeliveryLive = lazy(() => import('./delivery-live').then(module => ({ default: module.DeliveryLive })));

function periodOrders(orders, period) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  now.setDate(now.getDate() - (Number(period) - 1));
  return orders.filter(order => new Date(order.onlinePayment?.paidAt ?? order.pointPayment?.paidAt ?? order.created) >= now);
}

const flavorColors = ['#b82ad0', '#592a6a', '#dd9bd3', '#c890c0', '#b03fd8'];

function RevenueChart({ values, labels }) {
  const max = Math.max(600, Math.ceil(Math.max(...values) / 10000) * 100);
  const points = values.map((value, index) => [48 + index * 492 / (values.length - 1), 250 - (value / 100 / max) * 220]);
  const line = points.reduce((path, [x, y], index) => {
    if (!index) return `M${x},${y}`;
    const [lastX, lastY] = points[index - 1];
    const middle = (x + lastX) / 2;
    return `${path} C${middle},${lastY} ${middle},${y} ${x},${y}`;
  }, '');
  return <svg className="revenue-chart" viewBox="0 0 560 288" role="img" aria-label="Faturamento por hora, em reais">
    <defs><linearGradient id="revenue-fill" x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox"><stop stopColor="#c23fd8" stopOpacity=".61" /><stop offset="1" stopColor="#e39fd9" stopOpacity=".06" /></linearGradient></defs>
    {Array.from({ length: 7 }, (_, index) => {
      const y = 30 + index * 220 / 6;
      return <g key={index}><line x1="48" y1={y} x2="540" y2={y} /><text x="37" y={y + 4} textAnchor="end">{Math.round(max * (6 - index) / 6)}</text></g>;
    })}
    <path d={line + ' L540,250 H48 Z'} fill="url(#revenue-fill)" />
    <path d={line} fill="none" stroke="#a22ab5" strokeWidth="3" />
    {labels.map(([index, label]) => <text key={label} x={points[index][0]} y="276" textAnchor="middle">{label}</text>)}
  </svg>;
}

function FlavorChart({ leading }) {
  const total = leading.reduce((sum, [, count]) => sum + count, 0);
  let start = 0;
  const bands = leading.map(([, count], index) => {
    const end = start + count * 100 / total;
    const segment = `${flavorColors[index]} ${start}% ${end}%`;
    start = end;
    return segment;
  });
  return <div className="flavor-chart">
    <div className="flavor-ring" aria-hidden="true" style={{ background: total ? `conic-gradient(${bands.join(',')})` : undefined }} />
    {total ? <ul>{leading.map(([name, count], index) => <li key={name}><i style={{ background: flavorColors[index] }} /><span>{name}</span><b>{Math.round(count * 100 / total)}%</b></li>)}</ul>
      : <p className="muted">Os produtos vendidos aparecem aqui.</p>}
  </div>;
}

export function Reports({ dashboard }) {
  const { data } = useShop();
  const [period, setPeriod] = useState('1');
  const orders = periodOrders(data.orders.filter(visibleToStore), period);
  const total = orders.reduce((sum, order) => sum + order.total, 0);
  const byProduct = {};
  const hours = Array(24).fill(0);
  for (const order of orders) {
    hours[new Date(order.onlinePayment?.paidAt ?? order.created).getHours()] += order.total;
    for (const item of order.items) byProduct[item.name] = (byProduct[item.name] ?? 0) + item.qty;
  }
  const leading = Object.entries(byProduct).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const metrics = [
    [period === '1' ? 'Faturamento do dia' : 'Faturamento do período', money(total), TrendUp],
    ['Total de pedidos', orders.length, ClipboardText],
    ['Ticket médio', money(orders.length ? total / orders.length : 0), Ticket]
  ];
  return <><div className="section-heading finance-heading"><h1>{dashboard ? 'Visão financeira' : 'Relatórios de vendas'}</h1>
    <div className="row actions"><label><span className="sr-only">Período</span><select value={period} onChange={event => setPeriod(event.target.value)}><option value="1">Hoje</option><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option></select></label>
      {!dashboard && <button className="button outline" onClick={() => exportCsv('vendas-mooberry.csv', [['Pedido', 'Data', 'Canal', 'Status', 'Pagamento', 'Total (R$)'], ...orders.map(order => [order.id, date(order.created), order.channel, order.status, order.payments ? order.payments.map(({ method, amount }) => `${method} ${money(amount)}`).join(' / ') : order.method, (order.total / 100).toFixed(2).replace('.', ',')])])}>Exportar CSV</button>}</div></div>
    <div className="metrics finance-metrics">{metrics.map(([label, value, Icon]) => <article className="panel" key={label}><Icon size={34} /><span>{label}</span><strong>{value}</strong></article>)}</div>
    {dashboard && <DailySales orders={data.orders} operations={data.cashOperations} />}
    {dashboard && <Suspense fallback={<section className="panel" role="status">Carregando atividade do delivery…</section>}><DeliveryLive /></Suspense>}
    {!dashboard && <ProductProfit orders={orders} />}
    <div className="split finance-grid"><section className="panel revenue-panel">
      <h2>Faturamento por Hora</h2>
      {orders.length ? <RevenueChart values={hours} labels={[0, 4, 8, 12, 16, 20, 23].map(hour => [hour, hour + 'h'])} />
        : <Empty>Nenhuma venda registrada neste período.</Empty>}
    </section><div className="finance-side">
      <section className="panel"><h2>Top 5 Produtos Vendidos</h2><FlavorChart leading={leading} /></section>
      <section className="panel"><h2>Reconciliação e Fechamento</h2><p className="muted">{data.shift ? `Caixa aberto por ${data.shift.operator}` : 'Nenhum caixa aberto'}</p><a className="button primary full" href={href('cash')}><Wallet size={21} />{data.shift ? 'Conferir e fechar caixa' : 'Abrir caixa'}</a></section>
    </div></div>
  </>;
}
