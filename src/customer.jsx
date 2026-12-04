import React, { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, Bag, CaretDown, Eye, EyeSlash, House, MagnifyingGlass, Plus, Receipt, Sliders, User, X } from '@phosphor-icons/react';
import { availableAddons, awaitingDeliveryPayment, cartKeyFor, cartLines, date, money, quantity, searchText, startingPrice, subtotal } from './store';
import { availableLineStock, availableStock } from './recipe-stock.js';
import { Basket, Brand, Dialog, Empty, go, href, ItemChoices, ProductPhoto, useShop } from './ui';
import { ProductSelection } from './product-options';
import { PaymentMethodPicker } from './payment-method-picker';
import { onlineMethods } from './delivery-payment.js';
import { DeliveryPaymentActions, requestDeliveryPayment } from './delivery-payment.jsx';
import { cloudRequest, supabase } from './cloud-client';
import { AvatarPicker, AvatarUpload, CustomerAvatar } from './customer-avatar';
import { addressDraft, deliveryAddressText, normalizeDeliveryAddress } from './delivery-address.js';
import { DeliveryAddressFields } from './delivery-address-fields';
import { CollectionIcon } from './collection-icon';
import { isPartnerCode } from './partner-program.js';
import { MarketingPreferences } from './marketing-preferences-form';
import { fiscalCpf } from './fiscal-fields';
import { Turnstile, turnstileSiteKey } from './turnstile.jsx';
import { trackDelivery } from './delivery-activity';

const ProfilePartners = lazy(() => import('./partners-ui').then(module => ({ default: module.ProfilePartners })));
const FiscalInvoice = lazy(() => import('./fiscal-settings').then(module => ({ default: module.FiscalInvoice })));

function referralCode() {
  const code = new URLSearchParams(location.search).get('ref');
  return isPartnerCode(code) ? code : undefined;
}

function clearCouponLink() {
  const url = new URL(location.href);
  if (!url.searchParams.has('cupom')) return;
  url.searchParams.delete('cupom');
  history.replaceState(history.state, '', url);
}

const customerLinks = [
  ['delivery', 'Cardápio', House], ['search', 'Buscar', MagnifyingGlass],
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
      <div className="cart-drawer-items"><Basket cartKey="cart" /></div>
      <footer className="cart-drawer-actions">
        {items.length > 0 && <a className="button primary" href={href('checkout')} onClick={() => drawer.current.close()}>Continuar para entrega <ArrowRight size={18} /></a>}
        <div className="cart-drawer-secondary">
          {items.length > 0 && <a className="button outline" href={href('cart')} onClick={() => drawer.current.close()}>Ver sacola completa</a>}
          <button type="button" className="button outline" onClick={() => drawer.current.close()}>Continuar escolhendo</button>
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
  const { data, deliveryAddress, cartFeedback } = useShop();
  const [addressOpen, setAddressOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const drawer = useRef(null);
  const initialFeedbackVersion = useRef(cartFeedback?.version ?? 0);
  const auth = ['login', 'signup', 'recover'].includes(page);
  const items = cartLines(data.products, data.cart, data.addons);
  const count = quantity(items);
  const addressLabel = typeof deliveryAddress === 'string' ? deliveryAddress
    : deliveryAddress && `${deliveryAddress.street}, ${deliveryAddress.number}`;
  const added = cartFeedback?.key === 'cart' && cartFeedback.version > initialFeedbackVersion.current
    ? cartFeedback.version : 0;
  return <div className={`customer-shell customer-${page}`}>
    {!auth && <header className="shop-header">
      <div className="wrap row between">
        <Brand settings={data.settings} onRed />
        <button className="delivery-address" onClick={() => setAddressOpen(true)}>
          <span>Entregar em</span><strong><span>{addressLabel || 'Escolher endereço'}</span> <CaretDown size={15} /></strong>
        </button>
        <nav className="customer-nav" aria-label="Loja">
          {customerLinks.map(([key, label, Icon]) => <a key={key} href={href(key)} aria-current={page === key ? 'page' : undefined}><Icon size={21} />{label}</a>)}
        </nav>
        <button type="button" className="button outline bag" aria-label={`Sacola ${count}`} aria-haspopup="dialog" aria-expanded={cartOpen} aria-controls="cart-drawer" onClick={() => {
          if (drawer.current.open) return;
          drawer.current.showModal();
          setCartOpen(true);
        }}><Bag size={24} key={added} className={added ? 'motion-bag-icon' : undefined} /><span>Sacola</span>{count > 0 && <b key={count} className="motion-count">{count}</b>}</button>
      </div>
    </header>}
    <main className="wrap shop-main page-motion" id="content">{children}</main>
    {!auth && <CartDrawer drawer={drawer} items={items} onClose={() => setCartOpen(false)} />}
    {addressOpen && <AddressDialog close={() => setAddressOpen(false)} />}
  </div>;
}

const categoryOrder = ['Potes', 'Picolés', 'Milkshakes', 'Sorvetes', 'Bebidas'];

export function Catalog({ searching }) {
  const { data, changeCart, tell, cartFeedback } = useShop();
  const initialFeedbackVersion = useRef(cartFeedback?.version ?? 0);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Todos');
  const [order, setOrder] = useState('featured');
  const [sorting, setSorting] = useState(false);
  const [selected, setSelected] = useState(null);
  const basket = cartLines(data.products, data.cart, data.addons);
  const visibleCategories = ['Todos', ...categoryOrder].filter(name => !data.hiddenPosCollections.includes(name));
  const activeCategory = visibleCategories.includes(category) ? category : 'Todos';
  const products = data.products.filter(item => item.active && (activeCategory === 'Todos' || item.category === activeCategory)
    && searchText(item.name + ' ' + item.description).includes(searchText(query)));
  products.sort((a, b) => order === 'asc' ? startingPrice(a) - startingPrice(b)
    : order === 'desc' ? startingPrice(b) - startingPrice(a) : Number(b.featured) - Number(a.featured));
  function addProduct(product) {
    if (product.sizes?.length || availableAddons(product, data.addons).length) setSelected(product.id);
    else if (changeCart('cart', product.id, 1)) tell('Adicionado à sacola.');
  }
  const selectedProduct = data.products.find(product => product.id === selected);
  const showHighlights = !searching && activeCategory === 'Todos' && !query && order === 'featured' && products.some(product => product.featured);
  const groups = showHighlights
    ? [['Destaques da Semana', products.filter(product => product.featured)], ['Cardápio completo', products.filter(product => !product.featured)]]
    : [[activeCategory === 'Todos' ? (searching || query ? 'Resultados da busca' : 'Cardápio') : activeCategory, products]];
  return <section className="catalog-section">
    {searching && <h1>Buscar sabores</h1>}
    <div className="search catalog-search">
      <MagnifyingGlass size={23} /><input aria-label="Buscar no cardápio" autoFocus={searching} value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar no CREMOO..." />
      <button className="icon" aria-label="Ordenar produtos" onClick={() => setSorting(true)}><Sliders size={23} /></button>
    </div>
    {visibleCategories.length > 0 && <div className="category-rail" aria-label="Categorias">{visibleCategories.map(name => (
      <button key={name} aria-pressed={activeCategory === name}
        onClick={() => setCategory(name === activeCategory && !visibleCategories.includes('Todos') ? 'Todos' : name)}>
        <CollectionIcon name={name} />{name}
      </button>
    ))}</div>}
    {groups.filter(([, items]) => items.length).map(([title, items], index) => <section className="catalog-group" key={title}>
      <h2>{title}</h2>
      <div className={`shop-grid${showHighlights && index === 0 ? ' highlight-grid' : ''}`}>{items.map(product => <article className="shop-product" key={product.id}>
        <ProductPhoto photo={product.photo} />
        <div className="product-copy"><h3>{product.name}</h3><p>{product.description}</p>
          <div className="row between product-actions">
            <strong>{product.sizes?.length ? <small>Desde</small> : null}{money(startingPrice(product))}</strong>
            <button className="button primary motion-press" disabled={!availableStock(data, product, basket)} onClick={() => addProduct(product)}>
              {cartFeedback?.key === 'cart' && cartFeedback.productId === product.id && cartFeedback.version > initialFeedbackVersion.current
                ? <Plus key={cartFeedback.version} size={16} className="motion-added" />
                : <Plus size={16} />}
              {availableStock(data, product) ? 'Adicionar' : 'Esgotado'}
            </button>
          </div>
        </div>
      </article>)}</div>
    </section>)}
    {!products.length && <Empty>{data.products.length ? 'Nenhum produto encontrado para a busca.' : 'O cardápio ainda está vazio.'}</Empty>}
    {selectedProduct?.active && <ProductSelection product={selectedProduct} cartKey="cart" close={() => setSelected(null)} />}
    {sorting && <Dialog title="Ordenar cardápio" close={() => setSorting(false)}><form onSubmit={event => {
      event.preventDefault();
      setOrder(new FormData(event.currentTarget).get('order'));
      setSorting(false);
    }}><label>Ordem<select name="order" defaultValue={order}><option value="featured">Destaques primeiro</option><option value="asc">Menor preço</option><option value="desc">Maior preço</option></select></label><button className="button primary">Aplicar</button></form></Dialog>}
  </section>;
}

export function Cart({ paying }) {
  const { data, checkout, tell, customer, deliveryAddress, saveAddress, reload, admin } = useShop();
  const [method, setMethod] = useState('Pix');
  const [accountMode, setAccountMode] = useState(null);
  const [draft, setDraft] = useState({});
  const [editedAddress, setEditedAddress] = useState(null);
  const destinationDraft = editedAddress ?? addressDraft(deliveryAddress);
  const [placing, setPlacing] = useState(false);
  const [couponInput, setCouponInput] = useState(() => (new URLSearchParams(location.search).get('cupom') ?? '').slice(0, 24));
  const [coupon, setCoupon] = useState(null);
  const [couponMessage, setCouponMessage] = useState('');
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const checkoutAttempt = useRef(null);
  const placingLock = useRef(false);
  const accountHeading = useRef(null);
  const items = cartLines(data.products, data.cart, data.addons);
  const hasItems = items.length > 0;
  useEffect(() => {
    if (paying && hasItems && !admin) trackDelivery('checkout');
  }, [paying, hasItems, admin]);
  const fee = items.length ? data.settings.fee : 0;
  const cartSignature = JSON.stringify([data.session, fee, items.map(item => [item.key, item.qty, item.price])]);
  const applied = coupon?.signature === cartSignature && coupon.code === couponInput.trim().toUpperCase() ? coupon : null;
  const fields = [
    { name: 'name', label: 'Nome de quem recebe', autoComplete: 'name', fallback: customer?.name },
    { name: 'phone', label: 'Telefone com DDD', autoComplete: 'tel', type: 'tel', fallback: customer?.phone }
  ];
  return <><h1>{paying ? 'Finalizar pedido' : 'Sua sacola'}</h1>
    {paying && <section className="panel checkout-account" aria-labelledby="checkout-account-title">
      <div>
        <h2 id="checkout-account-title" ref={accountHeading} tabIndex={-1}>{customer ? `Olá, ${customer.name}` : 'Sua conta Cremoo'}</h2>
        <p className="muted">{customer ? 'Este pedido ficará no seu histórico.' : 'Entre ou crie uma conta para acompanhar seus pedidos.'}</p>
      </div>
      {!customer && <div className="row actions">
        <button className="button primary" type="button" onClick={() => setAccountMode('login')}>Entrar</button>
        <button className="button outline" type="button" onClick={() => setAccountMode('signup')}>Criar conta</button>
      </div>}
    </section>}
    <div className="split">
      <section className="panel"><h2>Itens do pedido</h2><Basket cartKey="cart" />
        <a className="button outline" href={href('delivery')}>Voltar ao cardápio</a></section>
      {!!items.length && <section className="panel">
        <h2>{paying ? 'Entrega e pagamento' : 'Resumo do pedido'}</h2>
        <div className="row between"><span>Taxa de entrega</span><b>{money(fee)}</b></div>
        {applied && <div className="row between"><span>Cupom {applied.code}</span><b>− {money(applied.discount)}</b></div>}
        <div className="row between total"><span>Total</span><strong>{money(subtotal(items) + fee - (applied?.discount ?? 0))}</strong></div>
        {paying && <form onSubmit={async event => {
          event.preventDefault();
          if (checkingCoupon) return;
          if (!customer) return setAccountMode('login');
          setCouponMessage('');
          setCoupon(null);
          setCheckingCoupon(true);
          try {
            const result = await cloudRequest('/api/shop', { action: 'coupon', code: couponInput, cart: data.cart });
            setCoupon({ ...result, signature: cartSignature });
          } catch (error) { setCouponMessage(error.message); }
          finally { setCheckingCoupon(false); }
        }}>
          <label>Cupom de desconto<input value={couponInput} maxLength={24} autoComplete="off" disabled={placing}
            onChange={event => { setCouponInput(event.target.value.toUpperCase()); setCouponMessage(''); }} /></label>
          <div className="row actions">
            <button className="button outline" disabled={!couponInput.trim() || checkingCoupon || placing}>{checkingCoupon ? 'Conferindo…' : 'Aplicar cupom'}</button>
            {couponInput && <button type="button" className="button outline" disabled={placing} onClick={() => {
              setCouponInput(''); setCoupon(null); setCouponMessage(''); clearCouponLink();
            }}>Remover cupom</button>}
          </div>
          {couponMessage && <p className="error" role="alert">{couponMessage}</p>}
          {applied && <p role="status">Cupom aplicado.</p>}
          {!applied && coupon && <p className="muted">A sacola mudou. Aplique o cupom novamente.</p>}
        </form>}
        {paying ? <form onSubmit={async event => {
          event.preventDefault();
          if (placingLock.current) return;
          if (!customer) return setAccountMode('login');
          if (couponInput.trim() && !applied) return tell('Aplique ou remova o cupom antes de continuar.');
          const form = new FormData(event.currentTarget);
          const destination = normalizeDeliveryAddress(destinationDraft);
          const contact = { name: form.get('name').trim(), phone: form.get('phone').trim() };
          const cpf = fiscalCpf(form.get('fiscalCpf'));
          if (!contact.name || !/^\d{10,11}$/.test(contact.phone.replace(/\D/g, ''))) return tell('Informe seu nome e um telefone com DDD.');
          if (!destination) return tell('Confira os campos do endereço de entrega.');
          if (data.settings.fiscalDelivery && !cpf) return tell('Informe um CPF válido para a nota fiscal.');
          if (!admin) trackDelivery('method', method);
          const ref = referralCode();
          const signature = JSON.stringify([data.session, data.cart, method, destination, contact, cpf, ref, applied?.code, applied?.discount]);
          if (checkoutAttempt.current?.signature !== signature) checkoutAttempt.current = { signature, id: crypto.randomUUID() };
          const onlineId = checkoutAttempt.current.id;
          placingLock.current = true;
          setPlacing(true);
          try {
            const deviceModel = (await Promise.race([
              navigator.userAgentData?.getHighEntropyValues?.(['model']).catch(() => null),
              new Promise(resolve => window.setTimeout(resolve, 350))
            ]))?.model;
            const result = await checkout('cart', { channel: 'Delivery', deliveryAddress: destination, contact, method, onlineId,
              referralCode: ref, fiscalCpf: cpf, coupon: applied?.code, couponDiscount: applied?.discount, deviceModel });
            if (!result) return;
            clearCouponLink();
            void saveAddress(destination).catch(failure => tell(failure.message));
            go('history');
            await requestDeliveryPayment('start', result);
            await reload();
          } catch (failure) { tell(failure.message); }
          finally { placingLock.current = false; setPlacing(false); }
        }}>
          {fields.map(({ name, label, type, autoComplete, fallback }) => <label key={name}>{label}
            <input required name={name} type={type} autoComplete={autoComplete} value={draft[name] ?? fallback ?? ''}
              onChange={event => setDraft(current => ({ ...current, [name]: event.target.value }))} />
          </label>)}
          <DeliveryAddressFields value={destinationDraft}
            onChange={update => setEditedAddress(previous => update(previous ?? addressDraft(deliveryAddress)))} required />
          {data.settings.fiscalDelivery && <label>CPF para a nota fiscal<input name="fiscalCpf" inputMode="numeric" maxLength={14} required />
            <small>O CPF identifica o destinatário na NFC-e para entrega em {data.settings.fiscalDelivery.city}, GO.</small>
          </label>}
          <PaymentMethodPicker label="Forma de pagamento online" method={method} onChange={value => {
            setMethod(value);
            if (!admin) trackDelivery('method', value);
          }} options={Object.keys(onlineMethods)} />
          <button className="button primary" disabled={placing || checkingCoupon}>{placing ? 'Preparando pedido…' : 'Continuar para pagamento'}</button>
        </form> : <a className="button primary" href={href('checkout')}>Continuar para entrega <ArrowRight size={18} /></a>}
      </section>}
    </div>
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
  </>;
}

export function History() {
  const { data, customer, setData, tell } = useShop();
  const orders = data.orders.filter(order => order.channel === 'Delivery' && order.customerId === data.session);
  function reorder(order) {
    const cart = { ...data.cart };
    let added = 0;
    for (const item of order.items) {
      const key = cartKeyFor(item.id, item.sizeId, item.addonIds);
      const [line] = cartLines(data.products, { [key]: 1 }, data.addons);
      if (!line?.active || !line.valid) continue;
      const available = availableLineStock(data, line, cartLines(data.products, cart, data.addons));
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
    <a className="history-profile" href={href('profile')}><CustomerAvatar customer={customer} />
      <span>Meu perfil<strong>{customer?.name ?? 'Conta de cliente'}</strong></span><ArrowRight size={21} /></a>
    <h1>Histórico de Pedidos</h1>
    {!orders.length && <div className="history-empty panel"><Receipt size={36} /><h2>Seu primeiro pedido começa no cardápio</h2><a className="button primary" href={href('delivery')}>Ver cardápio</a></div>}
    <div className="order-list">{orders.map(order => <article className="panel history-card" key={order.id}>
      <div className="row between"><h2>Pedido #{order.id}</h2><div className="order-meta"><time dateTime={order.created}>{date(order.created)}</time><span className="badge">{order.status}</span></div></div>
      <ul className="plain-list">{order.items.map(item => {
        const product = data.products.find(product => product.id === item.id);
        const photo = product?.sizes?.find(size => size.id === item.sizeId)?.photo || product?.photo;
        return <li className="row" key={item.key ?? item.id}>
          <ProductPhoto photo={photo} /><span><b>{item.qty}×</b> {item.name}<ItemChoices choices={item.choices} /></span>
        </li>;
      })}</ul>
      <p className="muted">{order.address} · {order.method}{order.onlinePayment ? ' online' : ' na entrega'}</p>
      {order.onlinePayment && <DeliveryPaymentActions order={order} />}
      <Suspense><FiscalInvoice order={order} /></Suspense>
      <div className="row between total"><strong>{money(order.total)}</strong>{!awaitingDeliveryPayment(order) && <button className="button primary" onClick={() => reorder(order)}>Refazer pedido</button>}</div>
    </article>)}</div>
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
        const response = await supabase.auth.signUp({ email, password, options: { ...captchaOptions, data: { name, phone }, emailRedirectTo: back.href } });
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
      <label htmlFor={passwordId}>Senha</label><div className="password-row"><input id={passwordId} name="password" type={visible ? 'text' : 'password'} autoComplete={signup ? 'new-password' : 'current-password'} minLength={signup ? 8 : undefined} required /><button type="button" className="icon outline" aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setVisible(!visible)}>{visible ? <EyeSlash size={21} /> : <Eye size={21} />}</button></div>
      {signup && <small>Use pelo menos 8 caracteres.</small>}
      {error && <p role="alert" className="error">{error}</p>}
      {challenge}
      <button className="button primary" disabled={pending || captchaRequired && !captchaToken}>{pending ? 'Aguarde…' : signup ? 'Criar conta' : 'Entrar'}</button>
      {!signup && <a className="account-switch" href={href('recover')}>Esqueci minha senha</a>}
  </form>;
}

export function Account({ signup, recovery = false, staff }) {
  const { data, customer } = useShop();
  if (recovery) return <section className="account-panel">
    <Brand settings={data.settings} />
    <h1>Recupere seu acesso</h1>
    <AccountForm recovery onSuccess={() => go('profile')} />
  </section>;
  return <section className="account-panel">
    <Brand settings={data.settings} />
    <h1>{staff ? 'Acesso da equipe' : signup ? 'Crie sua conta' : 'Entre na sua conta'}</h1>
    <p className="account-subtitle">{signup ? 'e aproveite as melhores delícias!' : 'Acesse seu perfil e acompanhe seus pedidos.'}</p>
    {staff && customer && <p className="notice">A conta atual não tem acesso à administração.</p>}
    <AccountForm signup={signup} onSuccess={() => { if (!staff) go('profile'); }} />
    {!staff && <p>{signup ? 'Já tem uma conta? ' : 'Ainda não tem conta? '}<a href={href(signup ? 'login' : 'signup')}>{signup ? 'Entrar' : 'Criar uma conta'}</a></p>}
    <a className="account-back" href={href('delivery')}>Voltar ao cardápio</a>
  </section>;
}

export function Profile() {
  const { data, signOut, tell, customer, deliveryAddress, updateProfile } = useShop();
  const [avatarVersion, setAvatarVersion] = useState(0);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [editedAddress, setEditedAddress] = useState(null);
  const [saving, setSaving] = useState(false);
  if (!customer) return <section className="panel narrow"><h1>Meu perfil</h1><p>Acesse sua conta para consultar seus pedidos e editar seus dados.</p><div className="row"><a className="button primary" href={href('login')}>Entrar</a><a className="button outline" href={href('signup')}>Criar conta</a></div></section>;
  return <section className="panel narrow profile-panel"><h1>Meu perfil</h1>
    <div className="customer-profile-header">
      <CustomerAvatar customer={customer} version={avatarVersion} />
      <div className="profile-identity">
        <p className="muted">{customer.email}</p>
        {customer.code && <span className="badge customer-code">Meu ID <strong>{customer.code}</strong></span>}
      </div>
      <div className="profile-avatar-actions">
        <AvatarUpload customer={customer} onSaved={async () => {
          await updateProfile({ avatar: 'photo' });
          setAvatarVersion(version => version + 1);
        }} />
        <button className="button outline" type="button" onClick={() => setAvatarPickerOpen(true)}>Escolher avatar</button>
      </div>
    </div>
    <form onSubmit={async event => {
      event.preventDefault();
      if (saving) return;
      const form = new FormData(event.currentTarget);
      const name = form.get('name').trim();
      const phone = form.get('phone').trim();
      if (!name || phone.replace(/\D/g, '').length < 10) return tell('Informe seu nome e um telefone com DDD.');
      const fields = { name, phone };
      if (editedAddress) {
        const address = normalizeDeliveryAddress(editedAddress);
        const started = Object.values(editedAddress).some(value => typeof value === 'string' ? value.trim() : value);
        if (started && !address) return tell('Confira a rua, o número, o bairro, a cidade, a UF e o CEP informado.');
        fields.address = address ? deliveryAddressText(address) : '';
        fields.deliveryAddress = address;
      }
      setSaving(true);
      try { await updateProfile(fields); setEditedAddress(null); }
      catch (failure) { return tell(failure.message); }
      finally { setSaving(false); }
      tell('Perfil atualizado.');
    }}>
      <label>Nome completo<input name="name" defaultValue={customer.name} autoComplete="name" required /></label>
      <label>Telefone com DDD<input name="phone" type="tel" defaultValue={customer.phone} autoComplete="tel" required /></label>
      <DeliveryAddressFields value={editedAddress ?? addressDraft(deliveryAddress)}
        onChange={update => setEditedAddress(previous => update(previous ?? addressDraft(deliveryAddress)))} />
      <button className="button primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar perfil'}</button>
    </form>
    <Suspense><ProfilePartners key={customer.id} initialAccount={data.myPartner} customerId={customer.id} /></Suspense>
    <MarketingPreferences key={'marketing-' + customer.id} customer={customer} save={updateProfile} />
    <button className="button outline" onClick={async () => {
      try { await signOut(); }
      catch (failure) { return tell(failure.message); }
      go('delivery');
    }}>Sair da conta</button>
    {avatarPickerOpen && <AvatarPicker customer={customer} close={() => setAvatarPickerOpen(false)}
      onChoose={avatar => updateProfile({ avatar })} />}
  </section>;
}
