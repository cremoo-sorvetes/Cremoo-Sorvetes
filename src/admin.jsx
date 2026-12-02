import React, { useState } from 'react';
import { ArrowLeft, ArrowsLeftRight, Bell, ChartBar, ClipboardText, Gear, IceCream, MagnifyingGlass, Package, ShoppingCart, Ticket, TrendUp, Users, Wallet } from '@phosphor-icons/react';
import { availableAddons, cartLines, categories, date, exportCsv, isPendingDelivery, money, orderPayments, reservedQuantity, searchText, startingPrice, subtotal, visibleToStore } from './store';
import { Basket, Brand, Dialog, Empty, href, ItemChoices, ProductPhoto, useShop } from './ui';
import { ProductSelection } from './product-options';
import { PosCustomer } from './pos-customer';
import { DailySales } from './daily-sales.jsx';
import { CashWithdrawal, ProductExchange } from './pos-operations.jsx';
import { CashOperations } from './cash';
import { PosPayment } from './pos-payment';
import { ProductProfit } from './product-profit';

export const adminLinks = [
  ['finance', 'Visão geral', ChartBar], ['pos', 'PDV / Vendas', ShoppingCart],
  ['orders', 'Pedidos', ClipboardText], ['cash', 'Caixa', Wallet], ['menu', 'Cardápio', IceCream],
  ['inventory', 'Estoque', Package],
  ['suppliers', 'Fornecedores', Users], ['reports', 'Relatórios', ChartBar], ['settings', 'Configurações', Gear]
];
const posOrder = ['CRE-04', 'CRE-03', 'CRE-05', 'CRE-02', 'CRE-01', 'CRE-06', 'CRE-07', 'CRE-08'];
const posPosition = id => posOrder.includes(id) ? posOrder.indexOf(id) : posOrder.length;

export function AdminShell({ page, children }) {
  const { data } = useShop();
  const pendingDeliveries = data.orders.filter(isPendingDelivery).length;
  const pointOfSale = page === 'pos';
  const financial = page === 'finance' || page === 'cash' || page === 'reports';
  return <div className={`admin-shell admin-${page}`}>
    <header className="admin-header row between">
      <Brand settings={data.settings} />
      <strong className="admin-title">{pointOfSale ? 'VENDAS • PDV' : financial ? 'Painel Financeiro & Vendas' : 'Sistema de Gestão / PDV'}</strong>
      <div className="row header-controls">
        <span className="operator"><small>{pointOfSale ? 'Atendente' : 'Unidade: ' + data.settings.unit}</small><b>{data.settings.operator}</b></span>
        <a className="button outline" href={href('cash')}><span className={data.shift ? 'dot open' : 'dot'} /> Caixa {data.shift ? 'aberto' : 'fechado'}</a>
        <a className="icon outline" href={href('delivery-orders')} aria-label={`Pedidos de delivery aguardando preparo: ${pendingDeliveries}`}>
          <Bell size={20} />{pendingDeliveries > 0 && <sup aria-hidden="true">{pendingDeliveries}</sup>}
        </a>
      </div>
    </header>
    <aside className="sidebar">
      <nav aria-label="Gestão">{adminLinks.map(([key, label, Icon]) => <React.Fragment key={key}>
        <a href={href(key)} className={key === 'menu' && ['menu', 'addons'].includes(page) ? 'active-section' : undefined}
          aria-current={key !== 'menu' && (page === key || (page === 'delivery-orders' && key === 'orders')) ? 'page' : undefined}><Icon size={21} />{label}</a>
        {key === 'menu' && ['menu', 'addons'].includes(page) && <div className="admin-submenu-group" role="group" aria-label="Submenus do Cardápio">
          <a href={href('menu')} aria-current={page === 'menu' ? 'page' : undefined}>Produtos</a>
          <a href={href('addons')} aria-current={page === 'addons' ? 'page' : undefined}>Acompanhamentos</a>
        </div>}
      </React.Fragment>)}</nav>
      <a className="back-shop" href={href('delivery')}><ArrowLeft size={18} /> Loja online</a>
    </aside>
    <div className="admin-body"><main className="admin-main page-motion" id="content">{children}</main></div>
  </div>;
}

export function Pos() {
  const { data, setData, changeCart, checkout, tell } = useShop();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [discount, setDiscount] = useState(0);
  const [modal, setModal] = useState('');
  const [selected, setSelected] = useState(null);
  const items = cartLines(data.products, data.posCart, data.addons);
  const linkedCustomer = data.customers.find(customer => customer.id === data.posCustomerId);
  const selectedProduct = data.products.find(product => product.id === selected);
  function addProduct(product) {
    if (product.sizes?.length || availableAddons(product, data.addons).length) setSelected(product.id);
    else changeCart('posCart', product.id, 1);
  }
  const base = subtotal(items);
  const applied = Math.min(base, discount);
  const products = data.products.filter(item => item.active
    && (category === 'Favoritos' ? item.featured : !category || item.category === category)
    && searchText(item.name + ' ' + item.sku).includes(searchText(query)))
    .sort((a, b) => posPosition(a.id) - posPosition(b.id));
  return <><h1 className="sr-only">PDV / Vendas</h1>
    <div className="row between pos-controls">
      <nav className="pos-links row" aria-label="Navegação do PDV"><a href={href('finance')}><ArrowLeft size={16} /> Visão geral</a><a href={href('orders')}>Pedidos</a><a href={href('inventory')}>Estoque</a></nav>
      <div className="row actions" role="group" aria-label="Operações do caixa">
        <button className="button outline" onClick={() => setModal('withdrawal')}><Wallet size={19} /> Sangria</button>
        <button className="button outline" onClick={() => setModal('exchange')}><ArrowsLeftRight size={19} /> Troca de produto</button>
      </div>
    </div>
    <div className="split pos-layout">
      <section><div className="pos-toolbar"><div className="chips">{['', 'Favoritos', ...categories].map(name => <button key={name} aria-pressed={category === name} onClick={() => setCategory(name)}>{name || 'Todos'}</button>)}</div>
        <form className="search" onSubmit={event => {
          event.preventDefault();
          const item = data.products.find(product => product.active && searchText(product.sku) === searchText(query));
          if (item) { addProduct(item); setQuery(''); }
        }}><MagnifyingGlass size={21} /><input aria-label="Buscar produto ou SKU" value={query} onChange={event => setQuery(event.target.value)} placeholder="Produto ou SKU" /></form></div>
        <div className="pos-grid">{products.map(item => <button key={item.id} className="pos-product motion-press" disabled={reservedQuantity(items, item.id) >= item.stock} onClick={() => addProduct(item)}>
          <ProductPhoto photo={item.photo} /><b>{item.name}</b><span>{item.sizes?.length ? 'Desde ' : ''}{money(startingPrice(item))} · {item.stock} un.</span></button>)}</div>
        {!products.length && <Empty>Nenhum produto corresponde à busca.</Empty>}
      </section>
      <section className="panel pos-basket"><h2>Pedido Atual</h2><PosCustomer /><Basket cartKey="posCart" />
        {!data.shift && <p className="notice">Caixa fechado. <a href={href('cash')}>Abrir caixa</a></p>}
        <div className="pos-summary">
          {!items.length && <div className="row between total"><span>Subtotal</span><b>{money(base)}</b></div>}
          <div className="row between"><span>Desconto</span><b>{money(applied)}</b></div>
          <div className="row between total"><span>Total</span><strong>{money(base - applied)}</strong></div>
          <div className="row actions"><button className="button outline" disabled={!items.length} onClick={() => setModal('discount')}>Desconto</button><button className="button outline" disabled={!items.length} onClick={() => setModal('clear')}>Limpar pedido</button></div>
          <button className="button primary full pos-pay" disabled={!data.shift || !items.length} onClick={() => setModal('payment')}>Ir para pagamento</button>
        </div>
      </section>
    </div>
    {selectedProduct?.active && <ProductSelection product={selectedProduct} cartKey="posCart" close={() => setSelected(null)} />}
    {modal === 'withdrawal' && <CashWithdrawal close={() => setModal('')} />}
    {modal === 'exchange' && <ProductExchange close={() => setModal('')} />}
    {modal === 'discount' && <Dialog title="Desconto do pedido" close={() => setModal('')}><form onSubmit={event => {
      event.preventDefault();
      setDiscount(Math.round(Number(new FormData(event.currentTarget).get('discount')) * 100));
      setModal('');
    }}><label>Valor em reais<input name="discount" type="number" min="0" max={base / 100} step="0.01" defaultValue={applied / 100} required /></label><button className="button primary">Aplicar desconto</button></form></Dialog>}
    {modal === 'clear' && <Dialog title="Limpar pedido?" close={() => setModal('')}><p>Os itens e o vínculo do cliente serão removidos do pedido atual.</p><button className="button primary" onClick={() => { setData(current => ({ ...current, posCart: {}, posCustomerId: null })); setDiscount(0); setModal(''); }}>Limpar itens</button></Dialog>}
    {modal === 'payment' && <PosPayment total={base - applied} customer={linkedCustomer} close={() => setModal('')} confirm={async payment => {
      const order = await checkout('posCart', { ...payment, channel: 'PDV', discount: applied, customerId: data.posCustomerId });
      if (order) { setModal(''); setDiscount(0); tell(`Venda #${order.id} registrada.`); }
    }} />}
  </>;
}

const statuses = ['Recebido', 'Em preparo', 'Saiu para entrega', 'Entregue'];

export function Orders({ initialChannel = '' }) {
  const { data, setData, tell } = useShop();
  const [channel, setChannel] = useState(initialChannel);
  const [selected, setSelected] = useState(null);
  const orders = data.orders.filter(order => visibleToStore(order) && (!channel || order.channel === channel));
  const order = data.orders.find(item => item.id === selected);
  const exchanges = order ? data.cashOperations.filter(operation => operation.type === 'exchange' && operation.orderId === order.id) : [];
  return <><div className="section-heading"><h1>Pedidos e vendas</h1><label>Canal<select value={channel} onChange={event => setChannel(event.target.value)}><option value="">Todos</option><option>Delivery</option><option>PDV</option></select></label></div>
    {!orders.length && <Empty>Nenhum pedido registrado neste canal.</Empty>}
    {!!orders.length && <div className="table-wrap"><table><thead><tr>{['Pedido', 'Data', 'Canal', 'Status', 'Total', 'Ações'].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{orders.map(item => <tr key={item.id}><td>#{item.id}</td><td>{date(item.created)}</td><td>{item.channel}</td><td><span className="badge">{item.status}</span></td><td>{money(item.total)}</td><td><button className="button outline" onClick={() => setSelected(item.id)}>Ver pedido #{item.id}</button></td></tr>)}</tbody></table></div>}
    {order && <Dialog title={`${order.channel === 'PDV' ? 'Cupom' : 'Pedido'} #${order.id}`} close={() => setSelected(null)}>
      {order.channel === 'PDV' && order.customerId && <div className="pos-order-customer">
        <strong>Cliente: {order.customerName ?? data.customers.find(person => person.id === order.customerId)?.name ?? 'Cadastro indisponível'}</strong>
        <small className="customer-id">ID {order.customerId}</small>
      </div>}
      <ul className="plain-list">{order.items.map(item => <li className="row between" key={item.key ?? item.id}><span>{item.qty}× {item.name}<ItemChoices choices={item.choices} /></span><b>{money(item.qty * item.price)}</b></li>)}</ul>
      {order.contact && <p>{order.contact.name} · {order.contact.phone}</p>}
      {order.address && <p>{order.address}</p>}
      {orderPayments(order).map(({ method, amount }) => <p key={method}>{method} · {money(amount)}</p>)}
      {exchanges.length > 0 && <><h3>Trocas deste cupom</h3><CashOperations operations={exchanges} /></>}
      {order.channel === 'Delivery' && order.status !== 'Entregue' && <form onSubmit={event => {
        event.preventDefault();
        const status = statuses[statuses.indexOf(order.status) + 1];
        setData(current => ({ ...current, orders: current.orders.map(item => item.id === order.id ? { ...item, status } : item) }));
        tell('Status do pedido atualizado.');
      }}><p>Status atual <b>{order.status}</b></p><button className="button primary">Marcar como {statuses[statuses.indexOf(order.status) + 1].toLowerCase()}</button></form>}
    </Dialog>}
  </>;
}

function periodOrders(orders, period) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  now.setDate(now.getDate() - (Number(period) - 1));
  return orders.filter(order => new Date(order.onlinePayment?.paidAt ?? order.created) >= now);
}

const flavorColors = ['#da2045', '#653423', '#f0c288', '#d89f80', '#e18f36'];
const exampleHours = [100, 300, 182, 405, 332, 455, 272].map(value => value * 100);
const exampleFlavors = [['Morango', 32], ['Chocolate', 28], ['Creme', 17], ['Flocos', 13], ['Caramelo', 10]];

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
    <defs><linearGradient id="revenue-fill" x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox"><stop stopColor="#e23550" stopOpacity=".61" /><stop offset="1" stopColor="#ff9e83" stopOpacity=".06" /></linearGradient></defs>
    {Array.from({ length: 7 }, (_, index) => {
      const y = 30 + index * 220 / 6;
      return <g key={index}><line x1="48" y1={y} x2="540" y2={y} /><text x="37" y={y + 4} textAnchor="end">{Math.round(max * (6 - index) / 6)}</text></g>;
    })}
    <path d={line + ' L540,250 H48 Z'} fill="url(#revenue-fill)" />
    <path d={line} fill="none" stroke="#be2140" strokeWidth="3" />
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
  const [period, setPeriod] = useState(dashboard && !data.orders.some(visibleToStore) ? 'example' : '1');
  const example = period === 'example';
  const orders = example ? [] : periodOrders(data.orders.filter(visibleToStore), period);
  const total = orders.reduce((sum, order) => sum + order.total, 0);
  const byProduct = {};
  const hours = Array(24).fill(0);
  for (const order of orders) {
    hours[new Date(order.onlinePayment?.paidAt ?? order.created).getHours()] += order.total;
    for (const item of order.items) byProduct[item.name] = (byProduct[item.name] ?? 0) + item.qty;
  }
  const leading = Object.entries(byProduct).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const metrics = [
    ['Faturamento do dia', money(example ? 425000 : total), TrendUp],
    ['Total de pedidos', example ? 142 : orders.length, ClipboardText],
    ['Ticket médio', money(example ? 425000 / 142 : orders.length ? total / orders.length : 0), Ticket]
  ];
  if (!example && period !== '1') metrics[0][0] = 'Faturamento do período';
  return <><div className="section-heading finance-heading"><h1>{dashboard ? 'Visão financeira' : 'Relatórios de vendas'}</h1>
    <div className="row actions"><label><span className="sr-only">Período</span><select value={period} onChange={event => setPeriod(event.target.value)}>{dashboard && <option value="example">Dados de exemplo</option>}<option value="1">Hoje</option><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option></select></label>
      {!dashboard && <button className="button outline" onClick={() => exportCsv('vendas-cremoo.csv', [['Pedido', 'Data', 'Canal', 'Status', 'Pagamento', 'Total (R$)'], ...orders.map(order => [order.id, date(order.created), order.channel, order.status, order.payments ? order.payments.map(({ method, amount }) => `${method} ${money(amount)}`).join(' / ') : order.method, (order.total / 100).toFixed(2).replace('.', ',')])])}>Exportar CSV</button>}</div></div>
    <div className="metrics finance-metrics">{metrics.map(([label, value, Icon]) => <article className="panel" key={label}><Icon size={34} /><span>{label}</span><strong>{value}</strong></article>)}</div>
    {dashboard && <DailySales orders={data.orders} operations={data.cashOperations} />}
    {!dashboard && <ProductProfit orders={orders} />}
    <div className="split finance-grid"><section className="panel revenue-panel">
      <div className="row between"><h2>Faturamento por Hora</h2>{example && <span className="badge">Exemplo</span>}</div>
      <RevenueChart values={example ? exampleHours : hours} labels={example ? [10, 12, 14, 16, 18, 20, 22].map((hour, i) => [i, hour + 'h']) : [0, 4, 8, 12, 16, 20, 23].map(hour => [hour, hour + 'h'])} />
      {!example && !orders.length && <p className="muted">Nenhuma venda registrada neste período.</p>}
    </section><div className="finance-side">
      <section className="panel"><h2>Top 5 Produtos Vendidos</h2><FlavorChart leading={example ? exampleFlavors : leading} /></section>
      <section className="panel"><h2>Reconciliação e Fechamento</h2><p className="muted">{data.shift ? `Caixa aberto por ${data.shift.operator}` : 'Nenhum caixa aberto'}</p><a className="button primary full" href={href('cash')}><Wallet size={21} />{data.shift ? 'Conferir e fechar caixa' : 'Abrir caixa'}</a></section>
    </div></div>
  </>;
}
