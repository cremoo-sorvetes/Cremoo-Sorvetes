import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowsLeftRight, MagnifyingGlass, Printer, Wallet } from '@phosphor-icons/react';
import { date, hasProductOptions, money, orderPayments, posCartLines, posCollections, posProducts, searchText, startingPrice, subtotal, visibleToStore } from './store';
import { paidAddonCollection, paidAddonProducts } from './paid-addons';
import { availableStock, saleAvailability } from './recipe-stock.js';
import { ProductSupply } from './product-supply';
import { Basket, Dialog, Empty, href, ItemChoices, ProductPhoto, useShop } from './ui';
import { ProductSelection } from './product-options';
import { PosCustomer } from './pos-customer';
import { CashWithdrawal, DeliveryControl, ProductExchange } from './pos-operations.jsx';
import { CashOpeningForm, CashOperations } from './cash';
import { PointPaymentStatus, PosPayment } from './pos-payment';
import { pointInProgress } from './point-methods.js';
import { cloudRequest } from './cloud-client';
import { normalizeLocation } from './delivery-address.js';
import { deliveryOnRoute, deliveryReady, deliveryStatuses } from './partner-program.js';
import { partnerRequest } from './partners-ui';
import { FiscalInvoice } from './fiscal-settings';
import { OptionPicker } from './option-picker';
import { desktopTerminal } from './terminal-client.js';
import { AppearanceButton, AppearancePanel, AppearanceSearch, AppearanceTabs, useGlassWidgets } from './appearance-controls';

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
