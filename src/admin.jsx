import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowsLeftRight, Bell, ChartBar, ClipboardText, Gear, IceCream, MagnifyingGlass, Package, Printer, ShoppingCart, Storefront, Ticket, TrendUp, Users, Wallet } from '@phosphor-icons/react';
import { date, exportCsv, hasProductOptions, isPendingDelivery, money, orderPayments, posCartLines, posCollections, posProducts, searchText, startingPrice, subtotal, visibleToStore } from './store';
import { paidAddonCollection, paidAddonProducts } from './paid-addons';
import { availableStock, saleAvailability } from './recipe-stock.js';
import { ProductSupply } from './product-supply';
import { Basket, Brand, Dialog, Empty, href, ItemChoices, ProductPhoto, useShop } from './ui';
import { ProductSelection } from './product-options';
import { PosCustomer } from './pos-customer';
import { DailySales } from './daily-sales.jsx';
import { CashWithdrawal, DeliveryControl, ProductExchange } from './pos-operations.jsx';
import { CashOpeningForm, CashOperations } from './cash';
import { PointPaymentStatus, PosPayment } from './pos-payment';
import { pointInProgress } from './point-methods.js';
import { cloudRequest } from './cloud-client';
import { ProductProfit } from './product-profit';
import { normalizeLocation } from './delivery-address.js';
import { deliveryOnRoute, deliveryReady, deliveryStatuses } from './partner-program.js';
import { partnerRequest } from './partners-ui';
import { FiscalInvoice } from './fiscal-settings';
import { settingsSections } from './settings-sections';
import { OptionPicker } from './option-picker';
import { desktopTerminal, terminalPages } from './terminal-client.js';
import { AppearanceButton, AppearancePanel, AppearanceSearch, AppearanceTabs, useGlassWidgets } from './appearance-controls';
import './stores.css';

const DeliveryLive = lazy(() => import('./delivery-live').then(module => ({ default: module.DeliveryLive })));
const PreparationPrint = lazy(() => import('./order-print').then(module => ({ default: module.PreparationPrint })));
const ReceiptReprint = lazy(() => import('./order-print').then(module => ({ default: module.ReceiptReprint })));

function PreparationPrintButton({ order }) {
  const [preview, setPreview] = useState(false);
  return <>
    <button className="button outline" type="button" onClick={() => setPreview(true)}><Printer size={18} aria-hidden="true" />
      {order.channel === 'Delivery' ? 'Via de coleta' : 'Ver comanda de copa'}</button>
    {preview && <Suspense><PreparationPrint order={order} close={() => setPreview(false)} /></Suspense>}
  </>;
}

export const adminLinks = [
  ['finance', 'Visão geral', ChartBar], ['pos', 'PDV / Vendas', ShoppingCart],
  ['orders', 'Pedidos', ClipboardText], ['clients', 'Clientes', Users], ['cash', 'Caixa', Wallet], ['menu', 'Cardápio', IceCream],
  ['inventory', 'Estoque', Package],
  ['suppliers', 'Fornecedores', Users], ['reports', 'Relatórios', ChartBar], ['stores', 'Lojas', Storefront], ['settings', 'Configurações', Gear]
];

export function AdminShell({ page, children }) {
  const { data, signOut, tell } = useShop();
  const pendingDeliveries = data.orders.filter(isPendingDelivery).length;
  const pointOfSale = page === 'pos';
  const menuSection = ['menu', 'addons', 'pos-collections'].includes(page);
  const settingsSection = settingsSections.some(([route]) => route === page);
  const financial = page === 'finance' || page === 'cash' || page === 'reports';
  return <div className={`admin-shell admin-${page}`}>
    <header className="admin-header row between">
      <Brand settings={data.settings} />
      <strong className="admin-title">{pointOfSale ? 'VENDAS • PDV' : financial ? 'Painel Financeiro & Vendas' : 'Sistema de Gestão / PDV'}</strong>
      <div className="row header-controls">
        <span className="operator"><small>{desktopTerminal ? data.settings.unit || 'PC sem loja vinculada'
          : pointOfSale ? 'Atendente' : 'Unidade: ' + data.settings.unit}</small><b>{data.settings.operator}</b></span>
        <AppearanceButton as="a" className="button outline cash-status" href={href('cash')}>
          <span className={data.shift ? 'dot open' : 'dot'} /> Caixa {data.shift ? 'aberto' : 'fechado'}
        </AppearanceButton>
        <a className="icon outline" href={href('delivery-orders')} aria-label={`Pedidos de delivery aguardando preparo: ${pendingDeliveries}`}>
          <Bell size={20} />{pendingDeliveries > 0 && <sup aria-hidden="true">{pendingDeliveries}</sup>}
        </a>
        {desktopTerminal && pointOfSale && <button className="button outline" onClick={() => signOut().catch(error => tell(error.message))}>Sair</button>}
      </div>
    </header>
    <aside className="sidebar">
      <nav aria-label="Gestão">{(desktopTerminal ? adminLinks.map(item => item[0] === 'orders' ? ['delivery-orders', 'Delivery', item[2]] : item)
        .filter(([key]) => terminalPages.includes(key)) : adminLinks).map(([key, label, Icon]) => <React.Fragment key={key}>
        <a href={href(key)} className={(key === 'menu' && menuSection) || (key === 'settings' && settingsSection) ? 'active-section' : undefined}
          aria-current={!['menu', 'settings'].includes(key) && (page === key || (page === 'delivery-orders' && key === 'orders')) ? 'page' : undefined}><Icon size={21} />{label}</a>
        {key === 'menu' && menuSection && <div className="admin-submenu-group" role="group" aria-label="Submenus do Cardápio">
          <a href={href('menu')} aria-current={page === 'menu' ? 'page' : undefined}>Produtos</a>
          <a href={href('addons')} aria-current={page === 'addons' ? 'page' : undefined}>Acompanhamentos</a>
          <a href={href('pos-collections')} aria-current={page === 'pos-collections' ? 'page' : undefined}>Coleções</a>
        </div>}
        {key === 'settings' && settingsSection && <div className="admin-submenu-group settings-sidebar-menu" role="group" aria-label="Submenus de Configurações">
          {settingsSections.map(([route, name]) => <a key={route} href={href(route)} aria-current={page === route ? 'page' : undefined}>{name}</a>)}
        </div>}
      </React.Fragment>)}</nav>
      {desktopTerminal ? <button type="button" className="button outline back-shop" onClick={() => signOut().catch(error => tell(error.message))}>Sair do PDV</button>
        : <a className="back-shop" href={href('delivery')}><ArrowLeft size={18} /> Loja online</a>}
    </aside>
    <div className="admin-body"><main className="admin-main page-motion" id="content">{children}</main></div>
  </div>;
}

export function Pos() {
  const { data, operator, setData, changeCart, checkout, tell, reload } = useShop();
  const needsStore = operator && !data.settings.storeId;
  const glass = useGlassWidgets();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Todos');
  const [discount, setDiscount] = useState(0);
  const [modal, setModal] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [selected, setSelected] = useState(null);
  const [supplyId, setSupplyId] = useState(null);
  const [pointOrder, setPointOrder] = useState(null);
  const localPoint = useRef(null);
  const items = posCartLines(data);
  const pendingPoint = data.orders.find(order => (operator || !order.storeId) && pointInProgress(order));
  const linkedCustomer = data.customers.find(customer => customer.id === data.posCustomerId);
  const selectedProduct = data.products.find(product => product.id === selected);
  const supply = data.products.find(product => product.id === supplyId);
  function addProduct(product) {
    if (hasProductOptions(product, data.addons)) setSelected(product.id);
    else changeCart('posCart', product.id, 1);
  }
  const base = subtotal(items);
  const applied = Math.min(base, discount);
  const collections = posCollections.filter(name => !data.hiddenPosCollections.includes(name));
  const selectedCollection = collections.includes(category) ? category : 'Todos';
  const search = searchText(query);
  const catalog = posProducts(data);
  const products = catalog.filter(item => item.active
    && (!item.standaloneAddonId || selectedCollection !== 'Todos' || search)
    && (selectedCollection === 'Favoritos' ? item.featured : selectedCollection === 'Todos' || item.category === selectedCollection)
    && searchText(item.name + ' ' + (item.sku ?? '')).includes(search))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const pendingAddonRules = selectedCollection === paidAddonCollection && data.fiscalPdv
    && paidAddonProducts(data).some(item => item.active && !data.posFiscalAddonIds?.includes(item.id));
  const pointRequest = (action, id) => cloudRequest('/api/delivery-payment/' + action, { id });
  const classicCollections = <div className="chips" role="group" aria-label="Coleções do PDV">
    {collections.map(name => <button key={name} aria-pressed={selectedCollection === name}
      onClick={() => setCategory(name === selectedCollection && !collections.includes('Todos') ? 'Todos' : name)}>{name}</button>)}
  </div>;
  async function finishPoint(result) {
    const local = localPoint.current;
    if (local?.id === result.payment.id) localPoint.current = null;
    setModal('');
    setPointOrder(null);
    if (result.payment.state === 'paid') {
      if (local?.id === result.payment.id && local.cart === JSON.stringify(data.posCart) && local.customerId === data.posCustomerId) {
        setData(current => ({ ...current, posCart: {}, posCustomerId: null }));
        setDiscount(0);
      }
      setReceipt(result.order);
    } else tell('A cobrança da Point foi encerrada sem confirmação de pagamento.');
    await reload({ afterCurrent: true });
  }
  useEffect(() => {
    if (modal || !localPoint.current) return;
    const order = data.orders.find(item => item.pointPayment?.id === localPoint.current.id);
    if (order && !pointInProgress(order)) void finishPoint({ order, payment: order.pointPayment });
  }, [modal, data.orders]);
  return <><h1 className="sr-only">PDV / Vendas</h1>
    <div className="row between pos-controls">
      <nav className="pos-links row" aria-label="Navegação do PDV">{desktopTerminal
        ? <><a href={href('cash')}>Caixa</a><a href={href('delivery-orders')}>Delivery</a><a href={href('inventory')}>Estoque</a><a href={href('reports')}>Relatórios</a></>
        : <><a href={href('finance')}><ArrowLeft size={16} /> Visão geral</a><a href={href('orders')}>Pedidos</a><a href={href('inventory')}>Estoque</a></>}</nav>
      <div className="row actions" role="group" aria-label="Operações do caixa">
        <AppearanceButton className="button outline" onClick={() => setModal('withdrawal')}><Wallet size={19} /> Sangria</AppearanceButton>
        <DeliveryControl />
        <AppearanceButton className="button outline" onClick={() => setModal('exchange')}><ArrowsLeftRight size={19} /> Troca de produto</AppearanceButton>
      </div>
    </div>
    <div className="split pos-layout">
      <section><div className="pos-toolbar">{collections.length > 0 && (glass
        ? <AppearanceTabs aria-label="Coleções do PDV" options={collections.map(name => ({ value: name, label: name }))}
          value={collections.includes(selectedCollection) ? selectedCollection : null} onValueChange={setCategory}
          onValueReselect={collections.includes('Todos') ? undefined : () => setCategory('Todos')} fallback={classicCollections} />
        : classicCollections)}
        <AppearanceSearch icon={<MagnifyingGlass size={21} />} label="Buscar produto ou SKU" value={query}
          onValueChange={setQuery} placeholder="Produto ou SKU" onSubmit={event => {
          event.preventDefault();
          const item = data.products.find(product => product.active && searchText(product.sku) === searchText(query));
          if (item) { addProduct(item); setQuery(''); }
        }} /></div>
        <div className="pos-grid">{products.map(item => {
          const stock = availableStock(data, item, items);
          const availability = desktopTerminal || stock || item.standaloneAddonId ? null : saleAvailability(data, item);
          const configure = !desktopTerminal && availability && !availability.stock;
          return <button key={item.id} className="pos-product motion-press" disabled={!desktopTerminal && !stock && !configure}
            onClick={() => configure ? setSupplyId(item.id) : addProduct(item)}>
            <ProductPhoto photo={item.photo} /><b>{item.name}</b>
            <span>{item.sizes?.length ? 'Desde ' : ''}{money(startingPrice(item))}{Number.isFinite(stock) && stock > 0 ? ` · ${stock} un.` : ''}</span>
            {!stock && !desktopTerminal && <small className="pos-product-status">{configure ? `${availability.label} · Configurar`
              : availableStock(data, item) ? 'Limite no pedido' : 'Sem insumos'}</small>}
          </button>;
        })}</div>
        {pendingAddonRules && <p className="notice">Adicionais com tributação pendente podem ser liberados em Configurações → Fiscal.</p>}
        {!products.length && <Empty>Nenhum produto corresponde à busca.</Empty>}
      </section>
      <AppearancePanel className="panel pos-basket" aria-label="Pedido atual"><h2>Pedido Atual</h2><PosCustomer /><Basket cartKey="posCart" />
        {needsStore ? <p className="notice">{data.shift
          ? 'Feche o caixa anterior para vincular este computador à loja do operador.'
          : 'Vincule o login do operador a uma loja no painel administrativo para registrar vendas.'}</p>
          : !data.shift && <p className="notice">Caixa fechado. Você pode abrir o caixa ao seguir para o pagamento.</p>}
        <div className="pos-summary">
          {!items.length && <div className="row between total"><span>Subtotal</span><b>{money(base)}</b></div>}
          <div className="row between"><span>Desconto</span><b>{money(applied)}</b></div>
          <div className="row between total"><span>Total</span><strong>{money(base - applied)}</strong></div>
          <div className="row actions">
            <AppearanceButton className="button outline" disabled={!items.length} onClick={() => setModal('discount')}>Desconto</AppearanceButton>
            <AppearanceButton className="button outline" disabled={!items.length} onClick={() => setModal('clear')}>Limpar pedido</AppearanceButton>
          </div>
          <AppearanceButton className="button primary full pos-pay" disabled={!pendingPoint && (needsStore || !items.length)} onClick={() => {
            if (pendingPoint) { setPointOrder(pendingPoint); setModal('point'); }
            else setModal('payment');
          }}>{pendingPoint ? 'Consultar cobrança na Point' : 'Ir para pagamento'}</AppearanceButton>
        </div>
      </AppearancePanel>
    </div>
    {selectedProduct?.active && <ProductSelection product={selectedProduct} cartKey="posCart" close={() => setSelected(null)} />}
    {supply && <ProductSupply product={supply} close={() => setSupplyId(null)} />}
    {modal === 'withdrawal' && <CashWithdrawal close={() => setModal('')} />}
    {modal === 'exchange' && <ProductExchange close={() => setModal('')} />}
    {modal === 'discount' && <Dialog title="Desconto do pedido" close={() => setModal('')}><form onSubmit={event => {
      event.preventDefault();
      setDiscount(Math.round(Number(new FormData(event.currentTarget).get('discount')) * 100));
      setModal('');
    }}><label>Valor em reais<input name="discount" type="number" min="0" max={base / 100} step="0.01" defaultValue={applied / 100} required /></label><button className="button primary">Aplicar desconto</button></form></Dialog>}
    {modal === 'clear' && <Dialog title="Limpar pedido?" close={() => setModal('')}><p>Os itens e o vínculo do cliente serão removidos do pedido atual.</p><button className="button primary" onClick={() => { setData(current => ({ ...current, posCart: {}, posCustomerId: null })); setDiscount(0); setModal(''); }}>Limpar itens</button></Dialog>}
    {modal === 'payment' && (!data.shift ? <Dialog title="Abrir caixa" close={() => setModal('')}>
      <p>Informe o dinheiro disponível no caixa para começar o turno e continuar com este pedido.</p>
      <CashOpeningForm proceed />
    </Dialog> : <PosPayment fiscal={data.fiscalPdv} total={base - applied} customer={linkedCustomer} close={() => setModal('')} confirm={async (payment, pointId) => {
      if (pointId) {
        localPoint.current = { id: pointId, cart: JSON.stringify(data.posCart), customerId: data.posCustomerId };
        let result;
        try {
          result = await cloudRequest('/api/delivery-payment/point-start', { ...payment, id: pointId, cart: data.posCart,
            discount: applied, expectedTotal: base - applied, customerId: data.posCustomerId, shiftId: data.shift?.id });
        } finally { await reload({ afterCurrent: true }); }
        if (!['starting', 'pending'].includes(result.payment.state)) return finishPoint(result);
        setPointOrder(result.order);
        setModal('point');
        return;
      }
      const order = await checkout('posCart', { ...payment, channel: 'PDV', discount: applied, customerId: data.posCustomerId });
      if (order) { setModal(''); setDiscount(0); setReceipt(order); }
    }} />)}
    {modal === 'point' && pointOrder && <PointPaymentStatus order={pointOrder} close={() => setModal('')} request={pointRequest} finish={finishPoint} />}
    {receipt && <Dialog title={`Venda #${receipt.id} registrada`} close={() => setReceipt(null)}>
      <p>Total pago <strong>{money(receipt.total)}</strong></p>
      {data.fiscalPdv ? <FiscalInvoice order={receipt} staff /> : <p className="muted">A emissão fiscal do PDV está desativada nas configurações.</p>}
      <PreparationPrintButton order={receipt} />
    </Dialog>}
  </>;
}

function DeliveryAssignment({ order }) {
  const { data, reload, tell } = useShop();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const couriers = data.customers.filter(customer => data.partners[customer.id]?.courier?.active);
  const assigned = data.customers.find(customer => customer.id === order.courier?.userId);
  const nextStatus = deliveryStatuses[deliveryStatuses.indexOf(order.status) + 1];
  const canChange = deliveryStatuses.includes(order.status) && order.status !== 'Entregue';
  const onRoute = order.status === deliveryOnRoute;
  const assignedActive = order.courier && data.partners[order.courier.userId]?.courier?.active;
  const needsCode = order.courier && [deliveryReady, deliveryOnRoute].includes(order.status);

  async function update(body, message) {
    if (saving) return;
    setError('');
    setSaving(true);
    try {
      await partnerRequest({ ...body, orderId: order.id });
      await reload();
      tell(message);
    } catch (failure) { setError(failure.message); }
    finally { setSaving(false); }
  }

  return <section className="partner-block">
    {order.courier && <p>Entregador <b>{assigned?.name ?? 'Cadastro indisponível'}</b> · {money(order.courier.amount)}</p>}
    {canChange && <>
      {(!onRoute || order.courier && !assignedActive) && !!(couriers.length || order.courier) && <form onSubmit={event => {
        event.preventDefault();
        const customerId = new FormData(event.currentTarget).get('courier') || null;
        void update({ action: 'assign', customerId }, customerId ? 'Entregador vinculado.' : 'Vínculo removido.');
      }}>
        <label>Entregador<select name="courier" key={order.courier?.userId ?? 'none'} defaultValue={order.courier?.userId ?? ''}>
          <option value="" disabled={onRoute}>Sem entregador vinculado</option>
          {order.courier && !couriers.some(item => item.id === order.courier.userId)
            && <option value={order.courier.userId} disabled>{assigned?.name ?? 'Entregador atual'} (inativo)</option>}
          {couriers.filter(item => item.id !== order.customerId).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <button className="button outline" disabled={saving}>Salvar entregador</button>
      </form>}
      <div className="row actions"><span>Status atual <b>{order.status}</b></span>
        {!needsCode && <button className="button primary" type="button" disabled={saving}
          onClick={() => update({ action: 'advance', fromStatus: order.status }, 'Status do pedido atualizado.')}>
          Marcar como {nextStatus.toLowerCase()}
        </button>}</div>
      {needsCode && <p className="muted">{onRoute ? 'O entregador precisa do código do cliente para concluir.' :
        'O entregador precisa do código da via de coleta para retirar o pedido.'}</p>}
    </>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}

export function Orders({ initialChannel = '' }) {
  const { data } = useShop();
  const [channel, setChannel] = useState(initialChannel);
  const [selected, setSelected] = useState(null);
  const [printing, setPrinting] = useState(null);
  const orders = data.orders.filter(order => visibleToStore(order) && (!channel || order.channel === channel));
  const order = data.orders.find(item => item.id === selected);
  const orderToPrint = data.orders.find(item => item.id === printing);
  const deliveryLocation = normalizeLocation(order?.deliveryAddress?.location);
  const orderCustomer = order?.customerId ? data.customers.find(person => person.id === order.customerId) : null;
  const influencer = order?.referral && data.customers.find(person => person.id === order.referral.userId);
  const customerCode = order?.customerCode ?? orderCustomer?.code;
  const exchanges = order ? data.cashOperations.filter(operation => operation.type === 'exchange' && operation.orderId === order.id) : [];
  return <><div className="section-heading"><h1>Pedidos e vendas</h1><OptionPicker className="orders-channel-picker" label="Canal do pedido" value={channel} onChange={setChannel}
    options={[{ value: '', label: 'Todos os pedidos' }, { value: 'PDV', label: 'Pedidos PDV' }, { value: 'Delivery', label: 'Pedidos do delivery' }]} /></div>
    {!orders.length && <Empty>Nenhum pedido registrado neste canal.</Empty>}
    {!!orders.length && <div className="table-wrap"><table><thead><tr>{['Pedido', 'Data', 'Canal', 'Status', 'Total', 'Ações'].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{orders.map(item => <tr key={item.id}><td>#{item.id}</td><td>{date(item.created)}</td><td>{item.channel}</td><td><span className="badge">{item.status}</span></td><td>{money(item.total)}</td><td>
      <div className="row actions order-print-actions">
        <button className="button outline" type="button" onClick={() => setSelected(item.id)}>Ver pedido #{item.id}</button>
        <button className="button outline" type="button" aria-label={`Reimprimir notinha do pedido #${item.id}`} onClick={() => setPrinting(item.id)}>
          <Printer size={18} aria-hidden="true" /> Reimprimir notinha
        </button>
      </div>
    </td></tr>)}</tbody></table></div>}
    {order && <Dialog title={`${order.channel === 'PDV' ? 'Cupom' : 'Pedido'} #${order.id}`} close={() => setSelected(null)}>
      {order.channel === 'PDV' && order.customerId && <div className="pos-order-customer">
        <strong>Cliente: {order.customerName ?? orderCustomer?.name ?? 'Cadastro indisponível'}</strong>
        {customerCode && <small className="customer-id">ID {customerCode}</small>}
      </div>}
      <ul className="plain-list">{order.items.map(item => <li className="row between" key={item.key ?? item.id}><span>{item.qty}× {item.name}<ItemChoices choices={item.choices} /></span><b>{money(item.qty * item.price)}</b></li>)}</ul>
      {order.contact && <p>{order.contact.name} · {order.contact.phone}</p>}
      {order.address && <p>{order.address}</p>}
      {order.operator && <p>Operador <b>{order.operator}</b></p>}
      {deliveryLocation && <p><a className="button outline"
        href={`https://www.google.com/maps/search/?api=1&query=${deliveryLocation.latitude}%2C${deliveryLocation.longitude}`}
        target="_blank" rel="noopener noreferrer">Ver localização no mapa</a></p>}
      {orderPayments(order).map(({ method, amount }) => <p key={method}>{method} · {money(amount)}</p>)}
      <FiscalInvoice order={order} staff />
      <div className="row actions order-print-actions">
        <button className="button outline" type="button" onClick={() => setPrinting(order.id)}>
          <Printer size={18} aria-hidden="true" /> Reimprimir notinha
        </button>
        {order.status !== 'Cancelado' && <PreparationPrintButton key={order.id} order={order} />}
      </div>
      {order.referral && <p>Influencer <b>{influencer?.name ?? 'Cadastro indisponível'}</b> · {money(order.referral.amount)}</p>}
      {exchanges.length > 0 && <><h3>Trocas deste cupom</h3><CashOperations operations={exchanges} /></>}
      {order.channel === 'Delivery' && <DeliveryAssignment key={order.id} order={order} />}
    </Dialog>}
    {orderToPrint && <Suspense><ReceiptReprint order={orderToPrint} close={() => setPrinting(null)} /></Suspense>}
  </>;
}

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
