import React, { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Bag, CaretDown, ChartLineUp, Clock, CreditCard, Eye, EyeSlash, House, LockKey, MagnifyingGlass, MapPin, Moped, Plus, QrCode, Receipt, Sliders, User, X } from '@phosphor-icons/react';
import { awaitingDeliveryPayment, cartKeyFor, date, deliveryCartLines, hasProductOptions, money, quantity, startingPrice, subtotal } from './store';
import { availableLineStock, availableStock } from './recipe-stock.js';
import { Basket, BasketItemDetails, Brand, Dialog, Empty, go, href, ItemChoices, ProductPhoto, useShop, useShopResource } from './ui';
import { ProductSelection } from './product-options';
import { openDeliveryCheckout, checkoutMinutes } from './delivery-payment.js';
import { DeliveryPaymentActions, requestDeliveryPayment } from './delivery-payment.jsx';
import { cloudRequest, supabase } from './cloud-client';
import { CustomerAvatar } from './customer-avatar';
import { addressDraft, deliveryAddressText, normalizeDeliveryAddress } from './delivery-address.js';
import { DeliveryAddressFields } from './delivery-address-fields';
import { CollectionIcon } from './collection-icon';
import { isPartnerCode } from './partner-program.js';
import { fiscalCpf } from './fiscal-fields';
import { Turnstile, turnstileSiteKey } from './turnstile.jsx';
import { desktopTerminal } from './terminal-client.js';
import { TerminalTokenField } from './terminal-token-field.jsx';
import { coverageMessage, deliveryCoverage } from './store-coverage.js';
import { trackDelivery } from './delivery-activity';
import { matchesCatalogSearch } from './catalog-discovery';
import { paidAddonCollection, paidAddonProducts } from './paid-addons';
import { CartAddons, PaidAddonCards } from './paid-addon-shelf';
import { AppearanceButton, AppearancePanel, AppearanceSearch, AppearanceTabs, useGlassWidgets } from './appearance-controls';
import './delivery-checkout.css';

const FiscalInvoice = lazy(() => import('./fiscal-settings').then(module => ({ default: module.FiscalInvoice })));

function referralCode() {
  const code = new URLSearchParams(location.search).get('ref');
  return isPartnerCode(code) ? code : undefined;
}

const referralVisits = new Map();

async function recordReferralClick(code) {
  if (referralVisits.has(code)) return;
  const storageKey = 'mooberry-referral-' + code;
  let previous;
  try { previous = JSON.parse(sessionStorage.getItem(storageKey)); } catch { /* storage is optional */ }
  if (previous?.at > Date.now() - 30 * 60_000) return;
  const visitId = crypto.randomUUID();
  referralVisits.set(code, visitId);
  try {
    const response = await fetch('/api/partners', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'referral-click', code, visitId }), keepalive: true });
    if (!response.ok) { referralVisits.delete(code); return; }
    try { sessionStorage.setItem(storageKey, JSON.stringify({ at: Date.now() })); } catch { /* storage is optional */ }
  } catch { referralVisits.delete(code); }
}

function clearCouponLink() {
  const url = new URL(location.href);
  if (!url.searchParams.has('cupom')) return;
  url.searchParams.delete('cupom');
  history.replaceState(history.state, '', url);
}

const customerLinks = [
  ['delivery', 'Cardápio', House],
  ['history', 'Pedidos', Receipt], ['profile', 'Perfil', User]
];

function CartDrawer({ drawer, items, onClose }) {
  return <dialog className="cart-drawer" id="cart-drawer" ref={drawer} aria-labelledby="cart-drawer-title"
    onClose={onClose}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) drawer.current.close();
    }}>
    <div className="cart-drawer-body">
      <header className="row between">
        <h2 id="cart-drawer-title"><Bag size={23} /> Sua sacola</h2>
        <button type="button" className="icon outline" aria-label="Fechar sacola" onClick={() => drawer.current.close()}><X size={20} /></button>
      </header>
      <div className="cart-drawer-items"><Basket cartKey="cart" /><CartAddons items={items} /></div>
      <footer className="cart-drawer-actions">
        {items.length > 0 && <AppearanceButton as="a" className="button primary" href={href('checkout')} onClick={() => drawer.current.close()}>Continuar para entrega <ArrowRight size={18} /></AppearanceButton>}
        <div className="cart-drawer-secondary">
          {items.length > 0 && <AppearanceButton as="a" className="button outline" href={href('cart')} onClick={() => drawer.current.close()}>Ver sacola completa</AppearanceButton>}
          <AppearanceButton className="button outline" onClick={() => drawer.current.close()}>Continuar escolhendo</AppearanceButton>
        </div>
      </footer>
    </div>
  </dialog>;
}

function AddressDialog({ close }) {
  const { deliveryAddress, saveAddress } = useShop();
  const [draft, setDraft] = useState(() => addressDraft(deliveryAddress));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  return <Dialog title="Atualizar endereço" close={close}>
    <form onSubmit={async event => {
      event.preventDefault();
      if (saving) return;
      setError('');
      setSaving(true);
      try { await saveAddress(draft); close(); }
      catch (failure) { setError(failure.message); setSaving(false); }
    }}>
      <DeliveryAddressFields value={draft} onChange={setDraft} required />
      {error && <p role="alert" className="error">{error}</p>}
      <button className="button primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar endereço'}</button>
    </form>
  </Dialog>;
}

export function CustomerShell({ page, children }) {
  const { data, deliveryOpen, deliveryAddress, cartFeedback } = useShop();
  const coverage = deliveryCoverage(data.settings.deliveryAreas, deliveryAddress);
  const [addressOpen, setAddressOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const drawer = useRef(null);
  const initialFeedbackVersion = useRef(cartFeedback?.version ?? 0);
  const auth = ['login', 'signup', 'recover'].includes(page);
  const courier = data.myPartner?.courier?.active;
  const links = courier || data.myPartner?.influencer?.active
    ? [customerLinks[0], ['function', 'Função', courier ? Moped : ChartLineUp], ...customerLinks.slice(1)]
    : customerLinks;
  useEffect(() => {
    const code = referralCode()?.toLowerCase();
    if (!code) return;
    const record = () => {
      if (document.visibilityState === 'visible' && !navigator.webdriver) void recordReferralClick(code);
    };
    record();
    document.addEventListener('visibilitychange', record);
    return () => document.removeEventListener('visibilitychange', record);
  }, []);
  const items = deliveryCartLines(data);
  const count = quantity(items);
  const addressLabel = typeof deliveryAddress === 'string' ? deliveryAddress
    : deliveryAddress && `${deliveryAddress.street}, ${deliveryAddress.number}`;
  const added = cartFeedback?.key === 'cart' && cartFeedback.version > initialFeedbackVersion.current
    ? cartFeedback.version : 0;
  return <div className={`customer-shell customer-${page}`}>
    {!auth && <header className="shop-header">
      <div className="wrap row between">
        <Brand settings={data.settings} />
        <button className="delivery-address" onClick={() => setAddressOpen(true)}>
          <span>Entregar em</span><strong><span>{addressLabel || 'Escolher endereço'}</span> <CaretDown size={15} /></strong>
        </button>
        <nav className="customer-nav" aria-label="Loja">
          {links.map(([key, label, Icon]) => <a key={key} href={href(key)} aria-current={page === key ? 'page' : undefined}><Icon size={21} />{label}</a>)}
        </nav>
        <AppearanceButton className="button outline bag" aria-label={`Sacola ${count}`} aria-haspopup="dialog" aria-expanded={cartOpen} aria-controls="cart-drawer" disabled={deliveryOpen === false} onClick={() => {
          if (drawer.current.open) return;
          drawer.current.showModal();
          setCartOpen(true);
        }}>
          <Bag size={24} key={`bag-${added}`} className={added ? 'motion-bag-icon' : undefined} />
          <span>Sacola</span>{count > 0 && <b key={`count-${count}`} className="motion-count">{count}</b>}
        </AppearanceButton>
      </div>
    </header>}
    <main className="wrap shop-main page-motion" id="content">
      {['delivery', 'search', 'cart'].includes(page) && coverageMessage[coverage] && <p className="notice">
        {coverageMessage[coverage]} <button type="button" className="button outline" onClick={() => setAddressOpen(true)}>Alterar endereço</button>
      </p>}
      {children}
    </main>
    {!auth && <CartDrawer drawer={drawer} items={items} onClose={() => setCartOpen(false)} />}
    {addressOpen && <AddressDialog close={() => setAddressOpen(false)} />}
  </div>;
}

const categoryOrder = ['Potes', 'Picolés', 'Milkshakes', 'Sorvetes', 'Açaí', 'Bebidas'];

export function Catalog({ searching }) {
  const { data, changeCart, tell, cartFeedback } = useShop();
  const glass = useGlassWidgets();
  const initialFeedbackVersion = useRef(cartFeedback?.version ?? 0);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Todos');
  const [order, setOrder] = useState('featured');
  const [sorting, setSorting] = useState(false);
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    if (searching) return;
    const url = new URL(location.href);
    const id = url.searchParams.get('produto');
    const product = id && document.getElementById('catalog-product-' + id);
    if (!product) return;
    product.scrollIntoView({ block: 'center' });
    url.searchParams.delete('produto');
    history.replaceState(history.state, '', url);
  }, [data.products, searching]);
  const basket = deliveryCartLines(data);
  const saleAddons = paidAddonProducts(data).filter(product => product.active);
  const visibleCategories = ['Todos', ...categoryOrder, ...(saleAddons.length ? [paidAddonCollection] : [])]
    .filter(name => !data.hiddenPosCollections.includes(name));
  const activeCategory = visibleCategories.includes(category) ? category : 'Todos';
  const products = data.products.filter(item => item.active && (activeCategory === 'Todos' || item.category === activeCategory)
    && !data.hiddenPosCollections.includes(item.category)
    && matchesCatalogSearch(item, query));
  products.sort((a, b) => order === 'asc' ? startingPrice(a) - startingPrice(b)
    : order === 'desc' ? startingPrice(b) - startingPrice(a) : Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  const listedAddons = activeCategory === paidAddonCollection || activeCategory === 'Todos' && (searching || query)
    ? saleAddons.filter(product => matchesCatalogSearch(product, query)).sort((a, b) =>
      order === 'asc' ? a.price - b.price : order === 'desc' ? b.price - a.price : a.name.localeCompare(b.name, 'pt-BR')) : [];
  function addProduct(product) {
    if (hasProductOptions(product, data.addons)) setSelected(product.id);
    else if (changeCart('cart', product.id, 1)) tell('Adicionado à sacola.');
  }
  const selectedProduct = data.products.find(product => product.id === selected);
  const browsingAll = !searching && activeCategory === 'Todos' && !query;
  const highlights = browsingAll && order === 'featured' ? products.filter(product => product.featured) : [];
  const regularProducts = highlights.length ? products.filter(product => !product.featured) : products;
  const groups = browsingAll ? [
    ['Destaques da Semana', highlights, true],
    [highlights.length ? 'Cardápio completo' : 'Cardápio', regularProducts.filter(product => product.category !== 'Açaí')],
    ['Açaí', regularProducts.filter(product => product.category === 'Açaí')]
  ] : [[activeCategory === 'Todos' ? 'Resultados da busca' : activeCategory, regularProducts]];
  const classicCategories = <div className="category-rail" aria-label="Categorias">{visibleCategories.map(name => (
    <button key={name} aria-pressed={activeCategory === name}
      onClick={() => setCategory(name === activeCategory && !visibleCategories.includes('Todos') ? 'Todos' : name)}>
      <CollectionIcon name={name} />{name}
    </button>
  ))}</div>;
  return <section className="catalog-section">
    {searching && <h1>Buscar sabores</h1>}
    <AppearanceSearch className="catalog-search" icon={<MagnifyingGlass size={23} />} label="Buscar no cardápio"
      autoFocus={searching} value={query} onValueChange={setQuery} placeholder="Buscar na MooBerry…">
      <button type="button" className="icon" aria-label="Ordenar produtos" onClick={() => setSorting(true)}><Sliders size={23} /></button>
    </AppearanceSearch>
    {visibleCategories.length > 0 && (glass
      ? <AppearanceTabs aria-label="Categorias" options={visibleCategories.map(name => ({ value: name, label: name, icon: <CollectionIcon name={name} /> }))}
        value={visibleCategories.includes(activeCategory) ? activeCategory : null} onValueChange={setCategory}
        onValueReselect={visibleCategories.includes('Todos') ? undefined : () => setCategory('Todos')} fallback={classicCategories} />
      : classicCategories)}
    {groups.filter(([, items]) => items.length).map(([title, items, highlighted]) => <section className="catalog-group" key={title}>
      <h2>{title}</h2>
      <div className={`shop-grid${highlighted ? ' highlight-grid' : ''}`}>{items.map(product => <article id={'catalog-product-' + product.id} className="shop-product" key={product.id}>
        {highlighted
          ? <div className="highlight-photo"><ProductPhoto photo={product.photo} /></div>
          : <ProductPhoto photo={product.photo} />}
        <div className="product-copy">
          {product.featured && !highlighted && <span className="badge catalog-featured-badge">Destaque</span>}
          <h3>{product.name}</h3>
          {product.description && <p className={highlighted && hasProductOptions(product, data.addons) ? 'highlight-summary' : undefined}>{product.description}</p>}
          <div className="row between product-actions">
            <strong>{product.sizes?.length ? <small>Desde</small> : null}{money(startingPrice(product))}</strong>
            <AppearanceButton className="button primary motion-press" disabled={!availableStock(data, product, basket)} onClick={() => addProduct(product)}>
              {cartFeedback?.key === 'cart' && cartFeedback.productId === product.id && cartFeedback.version > initialFeedbackVersion.current
                ? <Plus key={cartFeedback.version} size={16} className="motion-added" />
                : <Plus size={16} />}
              {availableStock(data, product) ? 'Adicionar' : 'Esgotado'}
            </AppearanceButton>
          </div>
        </div>
      </article>)}</div>
    </section>)}
    {!!listedAddons.length && <section className="catalog-group">
      <h2>{paidAddonCollection}</h2>
      <PaidAddonCards products={listedAddons} basket={basket} />
    </section>}
    {!products.length && !listedAddons.length && <Empty>{data.products.length ? 'Nenhum produto encontrado para a busca.' : 'O cardápio ainda está vazio.'}</Empty>}
    {selectedProduct?.active && <ProductSelection product={selectedProduct} cartKey="cart" close={() => setSelected(null)} />}
    {sorting && <Dialog title="Ordenar cardápio" close={() => setSorting(false)}><form onSubmit={event => {
      event.preventDefault();
      setOrder(new FormData(event.currentTarget).get('order'));
      setSorting(false);
    }}><label>Ordem<select name="order" defaultValue={order}><option value="featured">Destaques primeiro</option><option value="asc">Menor preço</option><option value="desc">Maior preço</option></select></label><button className="button primary">Aplicar</button></form></Dialog>}
  </section>;
}

export function Cart({ paying }) {
  const { data } = useShop();
  if (paying) return <DeliveryCheckout />;
  const items = deliveryCartLines(data);
  return <div className="delivery-checkout">
    <header className="delivery-checkout-heading"><h1>Sua sacola</h1></header>
    <div className="delivery-checkout-grid">
      <section className="panel delivery-checkout-card" aria-labelledby="basket-items-title">
        <h2 id="basket-items-title">Itens do pedido</h2>
        <Basket cartKey="cart" />
        <CartAddons items={items} />
        <a className="delivery-checkout-text-link" href={href('delivery')}>Voltar ao cardápio</a>
      </section>
      {!!items.length && <section className="panel delivery-checkout-card delivery-checkout-summary">
        <h2>Resumo do pedido</h2>
        <CheckoutTotals items={items} fee={data.settings.fee} />
        <a className="button primary full" href={href('checkout')}>Continuar para pagamento <ArrowRight size={19} aria-hidden="true" /></a>
      </section>}
    </div>
  </div>;
}

function CheckoutTotals({ items, fee, coupon }) {
  return <dl className="delivery-checkout-totals">
    <div><dt>Produtos</dt><dd>{money(subtotal(items))}</dd></div>
    <div><dt>Taxa de entrega</dt><dd>{fee ? money(fee) : 'Grátis'}</dd></div>
    {coupon && <div><dt>Desconto</dt><dd>− {money(coupon.discount)}</dd></div>}
    <div className="delivery-checkout-total"><dt>Total a pagar</dt><dd>{money(subtotal(items) + fee - (coupon?.discount ?? 0))}</dd></div>
  </dl>;
}

function DeliveryCheckout() {
  const { data, deliveryOpen, checkout, customer, deliveryAddress, saveAddress, reload, admin } = useShop();
  const [method, setMethod] = useState('Pix');
  const [accountMode, setAccountMode] = useState(null);
  const [draft, setDraft] = useState({});
  const [editedAddress, setEditedAddress] = useState(null);
  const [editingAddress, setEditingAddress] = useState(false);
  const destinationDraft = editedAddress ?? addressDraft(deliveryAddress);
  const savedDestination = normalizeDeliveryAddress(destinationDraft);
  const coverage = deliveryCoverage(data.settings.deliveryAreas, savedDestination);
  const coverageError = coverageMessage[coverage];
  const storedDestination = normalizeDeliveryAddress(addressDraft(deliveryAddress));
  const fiscalDelivery = data.settings.fiscalDelivery;
  const [placing, setPlacing] = useState(false);
  const [placedOrder, setPlacedOrder] = useState(null);
  const [error, setError] = useState('');
  const [couponInput, setCouponInput] = useState(() => (new URLSearchParams(location.search).get('cupom') ?? '').slice(0, 24));
  const [couponOpen, setCouponOpen] = useState(Boolean(couponInput));
  const [coupon, setCoupon] = useState(null);
  const [couponMessage, setCouponMessage] = useState('');
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const checkoutAttempt = useRef(null);
  const placingLock = useRef(false);
  const couponLock = useRef(false);
  const accountHeading = useRef(null);
  const checkoutHeading = useRef(null);
  const checkoutForm = useId();
  const items = deliveryCartLines(data);
  const hasItems = items.length > 0;
  const fee = hasItems ? data.settings.fee : 0;
  const cartSignature = JSON.stringify([data.session, fee, items.map(item => [item.key, item.qty, item.price])]);
  const applied = coupon?.signature === cartSignature && coupon.code === couponInput.trim().toUpperCase() ? coupon : null;
  const total = subtotal(items) + fee - (applied?.discount ?? 0);
  let recentId;
  try { recentId = sessionStorage.getItem('cremoo-last-delivery-payment'); } catch {}
  const paymentId = placedOrder?.onlinePayment.id ?? recentId;
  const confirmedOrder = paymentId && data.orders.find(order => order.onlinePayment?.id === paymentId);
  const paymentOrder = placedOrder
    ? confirmedOrder && confirmedOrder.onlinePayment.state !== 'new' ? confirmedOrder : placedOrder
    : !hasItems && (confirmedOrder ?? data.orders.find(awaitingDeliveryPayment));

  useEffect(() => {
    if (hasItems && deliveryOpen && !admin) trackDelivery('checkout');
  }, [hasItems, deliveryOpen, admin]);
  useShopResource('pricing', async active => {
    if (!applied || !customer || placingLock.current || couponLock.current) return;
    couponLock.current = true;
    setCheckingCoupon(true);
    try {
      const result = await cloudRequest('/api/shop', { action: 'coupon', code: applied.code, cart: data.cart,
        deliveryAddress: normalizeDeliveryAddress(destinationDraft) });
      if (active()) setCoupon(previous => previous === applied ? { ...result, signature: cartSignature } : previous);
    } catch (failure) {
      if (active()) {
        setCoupon(previous => previous === applied ? null : previous);
        setCouponMessage(failure.message);
      }
    } finally {
      couponLock.current = false;
      setCheckingCoupon(false);
    }
  }, Boolean(customer && applied && !placing));
  useEffect(() => {
    if (paymentOrder) checkoutHeading.current?.focus();
  }, [paymentOrder?.id]);
  useEffect(() => {
    function restore(event) {
      if (!event.persisted) return;
      placingLock.current = false;
      setPlacing(false);
      void reload();
    }
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, [reload]);

  async function applyCoupon(event) {
    event.preventDefault();
    if (couponLock.current || placingLock.current) return;
    if (!customer) return setAccountMode('login');
    couponLock.current = true;
    setCouponMessage('');
    setCoupon(null);
    setCheckingCoupon(true);
    try {
      const result = await cloudRequest('/api/shop', { action: 'coupon', code: couponInput, cart: data.cart,
        deliveryAddress: normalizeDeliveryAddress(destinationDraft) });
      setCoupon({ ...result, signature: cartSignature });
    } catch (failure) { setCouponMessage(failure.message); }
    finally { couponLock.current = false; setCheckingCoupon(false); }
  }

  async function pay(event) {
    event.preventDefault();
    if (!deliveryOpen || placingLock.current || couponLock.current) return;
    if (!customer) return setAccountMode('login');
    setError('');
    const form = new FormData(event.currentTarget);
    const contact = { name: form.get('name').trim(), phone: form.get('phone').trim() };
    const cpf = fiscalCpf(form.get('fiscalCpf'));
    if (!contact.name || !/^\d{10,11}$/.test(contact.phone.replace(/\D/g, ''))) return setError('Confira o nome e o telefone com DDD de quem recebe.');
    if (!savedDestination) return setError('Confira os campos do endereço de entrega.');
    if (coverageError) return setError(coverageError);
    if (fiscalDelivery && !cpf) return setError('Informe um CPF válido para a nota fiscal.');
    if (!admin) trackDelivery('method', method);
    const ref = referralCode();
    const signature = JSON.stringify([data.session, data.cart, method, savedDestination, contact, cpf, ref, applied?.code, total]);
    if (checkoutAttempt.current?.signature !== signature) checkoutAttempt.current = { signature, id: crypto.randomUUID() };
    const onlineId = checkoutAttempt.current.id;
    placingLock.current = true;
    setPlacing(true);
    let navigating = false;
    try {
      const deviceModel = (await Promise.race([
        navigator.userAgentData?.getHighEntropyValues?.(['model']).catch(() => null),
        new Promise(resolve => setTimeout(resolve, 350))
      ]))?.model;
      const order = await checkout('cart', { channel: 'Delivery', deliveryAddress: savedDestination, contact, method, onlineId,
        referralCode: ref, fiscalCpf: cpf, coupon: applied?.code, couponDiscount: applied?.discount, deviceModel, expectedTotal: total });
      setPlacedOrder(order);
      try { sessionStorage.setItem('cremoo-last-delivery-payment', order.onlinePayment.id); } catch {}
      clearCouponLink();
      if (editingAddress || !storedDestination) void saveAddress(savedDestination).catch(() => {});
      const result = await requestDeliveryPayment('start', order);
      setPlacedOrder({ ...order, onlinePayment: { ...order.onlinePayment, ...result } });
      navigating = openDeliveryCheckout(result);
      if (!navigating) await reload();
    } catch (failure) { setError(failure.message); }
    finally {
      if (!navigating) { placingLock.current = false; setPlacing(false); }
    }
  }

  if (paymentOrder) return <div className="delivery-checkout delivery-checkout-resume">
    <section className="panel delivery-checkout-card">
      <h1 tabIndex={-1} ref={checkoutHeading}>{placing ? 'Abrindo o Mercado Pago…' : 'Pagamento do pedido'}</h1>
      <p className="muted">Pedido #{paymentOrder.id} · {paymentOrder.method} · <strong>{money(paymentOrder.total)}</strong></p>
      {placing ? <p role="status">Você será direcionado para pagar com segurança.</p> : <>
        {error && <p className="error" role="alert">{error}</p>}
        <DeliveryPaymentActions order={paymentOrder} />
        <a className="delivery-checkout-text-link" href={href('history')}>Acompanhar meus pedidos</a>
      </>}
    </section>
  </div>;

  if (!hasItems) return <div className="delivery-checkout delivery-checkout-resume">
    <section className="panel delivery-checkout-card"><h1>Sua sacola está vazia</h1>
      <a className="button primary full" href={href('delivery')}>Ver cardápio</a>
    </section>
  </div>;

  const checkoutAction = <>
    {error && <p className="error" role="alert">{error}</p>}
    {coverageError && <p className="notice" role="status">{coverageError} Altere o endereço para continuar.</p>}
    {customer ? <AppearanceButton className="button primary full delivery-checkout-pay" form={checkoutForm} type="submit" disabled={placing || checkingCoupon || Boolean(coverageError)}>
      {placing ? 'Abrindo o Mercado Pago…' : `Pagar ${money(total)} com ${method === 'Pix' ? 'Pix' : 'cartão'}`} <ArrowRight size={19} aria-hidden="true" />
    </AppearanceButton> : <AppearanceButton className="button primary full delivery-checkout-pay" onClick={() => setAccountMode('login')}>
      Entrar para pagar {money(total)} <ArrowRight size={19} aria-hidden="true" />
    </AppearanceButton>}
    <small className="delivery-checkout-security"><LockKey size={15} aria-hidden="true" /> Pagamento seguro pelo Mercado Pago</small>
  </>;

  return <div className="delivery-checkout">
    <header className="delivery-checkout-heading">
      <h1 tabIndex={-1} ref={checkoutHeading}>Finalizar pedido</h1>
      <p className="muted">Confira a entrega e pague online com Pix ou cartão de crédito.</p>
    </header>
    <div className="delivery-checkout-grid">
      <form id={checkoutForm} className="panel delivery-checkout-card delivery-checkout-details" onSubmit={pay} aria-label="Dados da entrega">
        <h2 ref={accountHeading} tabIndex={-1}>Entrega</h2>
        {!customer && <div className="delivery-checkout-account">
          <p>Entre para usar seu endereço salvo e acompanhar a entrega.</p>
          <div className="row actions"><button className="button outline" type="button" onClick={() => setAccountMode('login')}>Entrar</button>
            <button className="button outline" type="button" onClick={() => setAccountMode('signup')}>Criar conta</button></div>
        </div>}
        <div className="form-grid delivery-checkout-contact">
          <label>Nome de quem recebe<input required name="name" autoComplete="name" value={draft.name ?? customer?.name ?? ''}
            onChange={event => setDraft(current => ({ ...current, name: event.target.value }))} /></label>
          <label>Telefone com DDD<input required name="phone" type="tel" autoComplete="tel" value={draft.phone ?? customer?.phone ?? ''}
            onChange={event => setDraft(current => ({ ...current, phone: event.target.value }))} /></label>
        </div>
        {storedDestination && !editingAddress && (!fiscalDelivery || storedDestination.postalCode) ? <div className="delivery-checkout-address">
          <MapPin size={22} aria-hidden="true" /><div><b>Endereço de entrega</b><p>{deliveryAddressText(savedDestination)}</p></div>
          <button type="button" className="delivery-checkout-text-link" onClick={() => setEditingAddress(true)}>Alterar</button>
        </div> : <DeliveryAddressFields value={destinationDraft}
          onChange={update => setEditedAddress(previous => update(previous ?? addressDraft(deliveryAddress)))} required postalRequired={Boolean(fiscalDelivery)} />}
        {fiscalDelivery && <label>CPF para a nota fiscal<input name="fiscalCpf" inputMode="numeric" maxLength={14} required />
          <small>O CPF identifica o destinatário na NFC-e.</small>
        </label>}
      </form>

      <AppearancePanel className="panel delivery-checkout-card delivery-checkout-summary" aria-labelledby="checkout-payment-title">
        <h2 id="checkout-payment-title">Pagamento</h2>
        <fieldset className="delivery-checkout-methods">
          <legend className="sr-only">Forma de pagamento</legend>
          {[['Pix', QrCode], ['Cartão de crédito', CreditCard]].map(([name, Icon]) =>
            <label key={name}><input type="radio" name="delivery-method" value={name} checked={method === name} disabled={placing}
              onChange={() => { setMethod(name); if (!admin) trackDelivery('method', name); }} />
              <span><Icon size={21} aria-hidden="true" />{name}</span>
            </label>)}
        </fieldset>
        <div className="delivery-checkout-review">
          <b>Seu pedido · {quantity(items)} {quantity(items) === 1 ? 'item' : 'itens'}</b>
          <a className="delivery-checkout-text-link" href={href('cart')}>Editar sacola</a>
          <ul>{items.map(item => <li key={item.key}><BasketItemDetails item={item} showQuantity />
            <b>{money(item.price * item.qty)}</b></li>)}</ul>
        </div>
        <details className="delivery-checkout-coupon" open={couponOpen} onToggle={event => setCouponOpen(event.currentTarget.open)}>
          <summary>{applied ? `Cupom ${applied.code} aplicado` : 'Tenho um cupom'}</summary>
          <form onSubmit={applyCoupon}>
            <label>Código do cupom<input value={couponInput} maxLength={24} autoComplete="off" disabled={placing}
              onChange={event => { setCouponInput(event.target.value.toUpperCase()); setCouponMessage(''); }} /></label>
            <div className="row actions">
              <button className="button outline" disabled={!couponInput.trim() || checkingCoupon || placing}>{checkingCoupon ? 'Conferindo…' : 'Aplicar'}</button>
              {couponInput && <button type="button" className="delivery-checkout-text-link" disabled={placing} onClick={() => {
                setCouponInput(''); setCoupon(null); setCouponMessage(''); clearCouponLink();
              }}>Remover</button>}
            </div>
            {couponMessage && <p className="error" role="alert">{couponMessage}</p>}
            {!applied && coupon && <p className="muted">Confira o desconto novamente após alterar a sacola.</p>}
          </form>
        </details>
        <CheckoutTotals items={items} fee={fee} coupon={applied} />
        <div className="delivery-checkout-timing"><Clock size={19} aria-hidden="true" />
          <span>Confirme o pagamento para seu pedido entrar na fila de preparo. O link vale por {checkoutMinutes} minutos.</span></div>
        <div className="delivery-checkout-cta">{checkoutAction}</div>
      </AppearancePanel>
    </div>
    {createPortal(<div className="delivery-checkout-mobile-cta">{checkoutAction}</div>, document.body)}
    {accountMode && !customer && <Dialog title={accountMode === 'signup' ? 'Crie sua conta' : 'Entre na sua conta'}
      className="checkout-account-dialog" close={() => setAccountMode(null)}>
      <div className="account-panel">
        <Brand settings={data.settings} linked={false} />
        <AccountForm key={accountMode} signup={accountMode === 'signup'} defaults={draft} onSuccess={() => {
          setAccountMode(null);
          requestAnimationFrame(() => accountHeading.current?.focus());
        }} />
        <p>{accountMode === 'signup' ? 'Já tem conta?' : 'Ainda não tem conta?'}{' '}
          <button className="account-switch" type="button" onClick={() => setAccountMode(accountMode === 'signup' ? 'login' : 'signup')}>
            {accountMode === 'signup' ? 'Entrar' : 'Criar conta'}
          </button>
        </p>
      </div>
    </Dialog>}
  </div>;
}

function HistoryOrder({ order, catalog, open, onToggle, deliveryOpen, reorder }) {
  const detailsId = useId();
  const waiting = awaitingDeliveryPayment(order);
  const time = date(order.created);
  const total = money(order.total);
  const statusStyle = waiting || order.status === 'Cancelado' ? ' warn' : order.status === 'Entregue' ? ' good' : '';
  return <article className="history-card" data-open={open}>
    <h2>
      <button className="history-order-toggle" type="button" aria-expanded={open} aria-controls={detailsId} onClick={onToggle}>
        <span className="history-order-number">Pedido #{order.id}</span>
        <strong className="history-order-amount">{total}</strong>
        <time dateTime={order.created}>{time}</time>
        <span className={`history-order-status badge${statusStyle}`}>{order.status}</span>
        <CaretDown className="history-order-caret" size={17} aria-hidden="true" />
      </button>
    </h2>
    <div className="history-order-details" id={detailsId} hidden={!open}>
      {open && <>
        {waiting && <DeliveryPaymentActions order={order} />}
        <ul className="history-order-items">
          {order.items.map((item, index) => {
            const product = catalog.find(product => product.id === item.id);
            const photo = product?.sizes?.find(size => size.id === item.sizeId)?.photo || product?.photo;
            return <li key={`${item.key ?? item.id}:${index}`}>
              <ProductPhoto photo={photo} />
              <span><b>{item.qty}×</b> {item.name}<ItemChoices choices={item.choices} /></span>
              {Number.isFinite(item.price) && <strong>{money(item.price * item.qty)}</strong>}
            </li>;
          })}
        </ul>
        {(order.address || order.method || order.fee > 0 || order.discount > 0) && <dl className="history-order-facts">
          {order.address && <div><dt>Entrega</dt><dd>{order.address}</dd></div>}
          {order.method && <div><dt>Pagamento</dt><dd>{order.method}{order.onlinePayment ? ' online' : ' na entrega'}</dd></div>}
          {order.fee > 0 && <div><dt>Taxa de entrega</dt><dd>{money(order.fee)}</dd></div>}
          {order.discount > 0 && <div><dt>Desconto</dt><dd>−{money(order.discount)}</dd></div>}
        </dl>}
        {order.onlinePayment && !waiting && <DeliveryPaymentActions order={order} />}
        {order.deliveryCode && <div className="notice delivery-confirmation-code">
          <b>Código de entrega</b> <strong>{order.deliveryCode}</strong>
          <small>Informe este código ao entregador quando receber o pedido.</small>
        </div>}
        <Suspense><FiscalInvoice order={order} /></Suspense>
        {!waiting && <button className="button primary history-reorder" type="button" disabled={!deliveryOpen}
          onClick={() => reorder(order)}>Refazer pedido</button>}
      </>}
    </div>
  </article>;
}

export function History() {
  const { data, deliveryOpen, customer, setData, tell } = useShop();
  const [openOrderId, setOpenOrderId] = useState(null);
  const catalog = [...data.products, ...paidAddonProducts(data)];
  const orders = data.orders.filter(order => order.channel === 'Delivery' && order.customerId === data.session)
    .sort((first, second) => Number(awaitingDeliveryPayment(second)) - Number(awaitingDeliveryPayment(first)));
  function reorder(order) {
    const cart = { ...data.cart };
    let added = 0;
    for (const item of order.items) {
      const key = cartKeyFor(item.id, item.sizeId, item.addonIds);
      const [line] = deliveryCartLines(data, { [key]: 1 });
      if (!line?.active || !line.valid) continue;
      const available = availableLineStock(data, line, deliveryCartLines(data, cart));
      if (available <= 0) continue;
      const count = Math.min(available, item.qty);
      cart[key] = (cart[key] ?? 0) + count;
      added += count;
    }
    if (!added) return tell('As opções deste pedido estão indisponíveis. Confira o cardápio atualizado.');
    setData(current => ({ ...current, cart }));
    if (added < quantity(order.items)) tell('A sacola inclui apenas as opções e quantidades disponíveis.');
    go('cart');
  }
  return <div className="history-content">
    <header className="history-heading">
      <h1>Histórico de pedidos</h1>
      <a className="history-profile" href={href('profile')}><CustomerAvatar customer={customer} />
        <span>Meu perfil</span><ArrowRight size={16} aria-hidden="true" /></a>
    </header>
    {deliveryOpen === false && <p className="notice">O delivery está fechado para novos pedidos.</p>}
    {!orders.length && <div className="history-empty panel"><Receipt size={36} /><h2>Seu primeiro pedido começa no cardápio</h2><a className="button primary" href={href('delivery')}>Ver cardápio</a></div>}
    {!!orders.length && <div className="history-order-list">
      {orders.map(order => <HistoryOrder key={order.id} order={order} catalog={catalog} deliveryOpen={deliveryOpen}
        open={openOrderId === order.id} onToggle={() => setOpenOrderId(current => current === order.id ? null : order.id)}
        reorder={reorder} />)}
    </div>}
  </div>;
}

function AccountForm({ signup, recovery = false, onSuccess, defaults = {} }) {
  const { tell, resetSession } = useShop();
  const passwordId = useId();
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [step, setStep] = useState(recovery ? 'recover' : 'credentials');
  const [accountEmail, setAccountEmail] = useState('');
  const [recoveryUser, setRecoveryUser] = useState('');
  const [notice, setNotice] = useState('');
  const [resendAfter, setResendAfter] = useState(0);
  const authLock = useRef(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [challengeAttempt, setChallengeAttempt] = useState(0);
  const credentials = step === 'credentials';
  const captchaRequired = Boolean(turnstileSiteKey && !recoveryUser && !(recovery && resetSession));
  const captchaOptions = captchaToken ? { captchaToken } : {};
  const challenge = captchaRequired && <Turnstile onToken={setCaptchaToken} attempt={challengeAttempt} />;

  function releaseAuth() {
    authLock.current = false;
    setPending(false);
    if (turnstileSiteKey) {
      setCaptchaToken('');
      setChallengeAttempt(value => value + 1);
    }
  }

  async function sendCode(email, recovery) {
    const response = recovery
      ? await supabase.auth.resetPasswordForEmail(email, { ...captchaOptions, redirectTo: new URL('/', location.origin).href })
      : await supabase.auth.resend({ type: 'signup', email, options: captchaOptions });
    if (response.error) throw response.error;
    setResendAfter(Date.now() + 60_000);
    setNotice(recovery ? 'Se existir uma conta com esse e-mail, você receberá o código de recuperação.' : 'Confira o código no seu e-mail.');
  }

  async function submit(event) {
    event.preventDefault();
    if (authLock.current || captchaRequired && !captchaToken) return;
    authLock.current = true;
    const form = new FormData(event.currentTarget);
    const email = form.get('email')?.trim().toLowerCase() || accountEmail;
    const password = form.get('password');
    setError('');
    setNotice('');
    setPending(true);
    try {
      if (step === 'recover' && !resetSession) {
        await sendCode(email, true);
        setAccountEmail(email);
        setStep('recovery-code');
        return;
      }
      if (step === 'signup-code') {
        const response = await supabase.auth.verifyOtp({ email, token: form.get('code').trim(), type: 'signup', options: captchaOptions });
        if (response.error || !response.data.session) return setError('Código inválido ou vencido. Confira o e-mail ou solicite outro código.');
      } else if (step === 'recovery-code' || recovery && resetSession) {
        let expected = recoveryUser || resetSession;
        if (!expected) {
          const verified = await supabase.auth.verifyOtp({ email, token: form.get('code').trim(), type: 'recovery', options: captchaOptions });
          if (verified.error || !verified.data.user) return setError('Código inválido ou vencido. Solicite um novo código, se precisar.');
          expected = verified.data.user.id;
          setRecoveryUser(expected);
        }
        const { data: { user } } = await supabase.auth.getUser();
        if (user?.id !== expected) return setError('A sessão mudou. Inicie a recuperação novamente.');
        const updated = await supabase.auth.updateUser({ password });
        if (updated.error) return setError('Não foi possível usar essa senha. Escolha uma senha diferente e tente novamente.');
        onSuccess();
        tell('Senha atualizada.');
        return;
      } else if (signup) {
        const name = form.get('name').trim();
        const phone = form.get('phone').trim();
        if (!name || phone.replace(/\D/g, '').length < 10) return setError('Informe seu nome e um telefone com DDD.');
        const back = new URL(location.href);
        back.search = '';
        const ref = referralCode();
        if (ref) back.searchParams.set('ref', ref);
        const marketing = { subscribed: form.get('marketing') === 'on' };
        const response = await supabase.auth.signUp({ email, password, options: { ...captchaOptions, data: { name, phone, marketing }, emailRedirectTo: back.href } });
        if (response.error) return setError('Não foi possível criar a conta com esses dados.');
        if (!response.data.session) {
          setAccountEmail(email);
          setResendAfter(Date.now() + 60_000);
          setStep('signup-code');
          return;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password, options: captchaOptions });
        if (error) return setError(error.name === 'AuthRetryableFetchError' || error.status >= 500
          ? 'O serviço de login está indisponível. Tente novamente em instantes.'
          : 'Confira o e-mail, a senha e a confirmação da conta.');
      }
      onSuccess();
      tell(signup ? 'Conta criada.' : 'Você entrou na sua conta.');
    } catch {
      setError('Não foi possível concluir a solicitação. Tente novamente em instantes.');
    } finally {
      releaseAuth();
    }
  }

  function changeStep(next) {
    setStep(next);
    setRecoveryUser('');
    setError('');
    setNotice('');
  }

  if (!credentials || recovery && resetSession) {
    const recovering = step !== 'signup-code';
    const verified = recoveryUser || recovery && resetSession;
    const asking = step === 'recover' && !verified;
    return <form key={step} onSubmit={submit}>
      <h2>{asking ? 'Recuperar senha' : recovering ? 'Definir nova senha' : 'Confirmar cadastro'}</h2>
      {asking ? <label>E-mail<input name="email" type="email" autoComplete="email" defaultValue={accountEmail} required /></label>
        : <>{accountEmail && <p className="muted">E-mail <strong>{accountEmail}</strong></p>}
          {!verified && <label>Código do e-mail<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" required /></label>}
          {recovering && <label>Nova senha<input name="password" type="password" autoComplete="new-password" minLength={8} required /></label>}
        </>}
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {challenge}
      <div className="row actions">
        <button className="button primary" disabled={pending || captchaRequired && !captchaToken}>{pending ? 'Aguarde…' : asking ? 'Enviar código' : recovering ? 'Salvar nova senha' : 'Confirmar código'}</button>
        {!asking && !verified && <button className="button outline" type="button" disabled={pending || captchaRequired && !captchaToken} onClick={async () => {
          if (authLock.current || captchaRequired && !captchaToken) return;
          if (Date.now() < resendAfter) return setError('Aguarde um minuto entre os envios.');
          authLock.current = true;
          setPending(true);
          setError('');
          try { await sendCode(accountEmail, recovering); }
          catch { setError('Não foi possível reenviar agora. Tente novamente em instantes.'); }
          finally { releaseAuth(); }
        }}>Reenviar código</button>}
        {!verified && <button className="button outline" type="button" disabled={pending} onClick={() => {
          if (asking) return go('login');
          changeStep(recovery ? 'recover' : 'credentials');
        }}>Voltar</button>}
      </div>
    </form>;
  }
  return <form onSubmit={submit}>
      {signup && <label>Nome completo<input name="name" autoComplete="name" defaultValue={defaults.name} required /></label>}
      <label>E-mail<input name="email" type="email" autoComplete="email" required /></label>
      {signup && <label>Telefone com DDD<input name="phone" type="tel" autoComplete="tel" defaultValue={defaults.phone} required /></label>}
      <div className="account-password">
        <label htmlFor={passwordId}>Senha</label>
        <div className="password-row">
          <input id={passwordId} name="password" type={visible ? 'text' : 'password'}
            autoComplete={signup ? 'new-password' : 'current-password'} minLength={signup ? 8 : undefined}
            aria-describedby={signup ? passwordId + '-hint' : undefined} required />
          <button type="button" className="icon outline" aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setVisible(!visible)}>
            {visible ? <EyeSlash size={21} /> : <Eye size={21} />}
          </button>
        </div>
        {signup && <small id={passwordId + '-hint'}>Use pelo menos 8 caracteres.</small>}
      </div>
      {signup && <label className="check signup-marketing"><input name="marketing" type="checkbox" defaultChecked />
        Receber novidades da MooBerry por e-mail. Você pode mudar essa opção no perfil.
      </label>}
      {error && <p role="alert" className="error">{error}</p>}
      {challenge}
      <button className="button primary" disabled={pending || captchaRequired && !captchaToken}>{pending ? 'Aguarde…' : signup ? 'Criar conta' : 'Entrar'}</button>
      {!signup && <a className="account-switch account-recovery-link" href={href('recover')}>Esqueci minha senha</a>}
  </form>;
}

function TerminalLoginForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [captchaToken, setCaptchaToken] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [requestApproval, setRequestApproval] = useState(false);
  const lock = useRef(false);

  return <form onSubmit={async event => {
    event.preventDefault();
    if (lock.current || turnstileSiteKey && !captchaToken) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    lock.current = true;
    setPending(true);
    setError('');
    try {
      const session = await cloudRequest('/api/terminals', {
        action: 'login', ...fields, captchaToken, requestApproval, label: desktopTerminal?.label
      });
      if (session.status === 'approval-required') {
        setRequestApproval(true);
        return;
      }
      const { error: sessionError } = await supabase.auth.setSession(session);
      if (sessionError) throw new Error('Não foi possível abrir a sessão do PDV. Tente novamente.');
    } catch (failure) { setError(failure.message); }
    finally {
      lock.current = false;
      setPending(false);
      setCaptchaToken('');
      setAttempt(value => value + 1);
    }
  }}>
    <label>Nome do operador<input name="name" autoComplete="username" maxLength={100} disabled={pending} required /></label>
    <TerminalTokenField masked disabled={pending} />
    {requestApproval && <p className="notice" role="status">Este computador foi removido do PDV. Envie uma nova solicitação para o administrador autorizar em Lojas.</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {turnstileSiteKey && <Turnstile onToken={setCaptchaToken} attempt={attempt} />}
    <button className="button primary" disabled={pending || Boolean(turnstileSiteKey && !captchaToken)}>
      {pending ? 'Aguarde…' : requestApproval ? 'Solicitar nova autorização' : 'Entrar'}
    </button>
  </form>;
}

export function Account({ signup, recovery = false, staff, terminal }) {
  const { data, customer, signedIn, signOut, tell } = useShop();
  if (recovery) return <section className="account-panel">
    <Brand settings={data.settings} />
    <h1>Recupere seu acesso</h1>
    <AccountForm recovery onSuccess={() => go('profile')} />
  </section>;
  return <section className={terminal ? 'account-panel terminal-access' : 'account-panel'}>
    <Brand settings={data.settings} />
    <h1>{terminal ? 'Acesso ao PDV' : staff ? 'Acesso da equipe' : signup ? 'Crie sua conta' : 'Entre na sua conta'}</h1>
    <p className="account-subtitle">{terminal ? 'Use o login criado pelo administrador da loja.' : signup ? 'e aproveite as melhores delícias!' : 'Acesse seu perfil e acompanhe seus pedidos.'}</p>
    {staff && customer && <p className="notice">A conta atual não tem acesso à administração.</p>}
    {terminal ? <TerminalLoginForm /> : <AccountForm signup={signup} onSuccess={() => { if (!staff) go('profile'); }} />}
    {!staff && <p>{signup ? 'Já tem uma conta? ' : 'Ainda não tem conta? '}<a href={href(signup ? 'login' : 'signup')}>{signup ? 'Entrar' : 'Criar uma conta'}</a></p>}
    {terminal ? signedIn && <button className="button outline" onClick={() => signOut().catch(error => tell(error.message))}>Sair da conta atual</button>
      : <a className="account-back" href={href('delivery')}>Voltar ao cardápio</a>}
  </section>;
}
