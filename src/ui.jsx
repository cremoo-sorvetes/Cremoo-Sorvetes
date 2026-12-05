import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { IceCream, Minus, Plus, X } from '@phosphor-icons/react';
import { cartLines, deliveryCartLines, initialData, money, quantity, registerOrder, subtotal } from './store';
import { availableLineStock } from './recipe-stock.js';
import { cloudRequest, signOutFromDevice, supabase } from './cloud-client';
import { deliveryAddressText, normalizeDeliveryAddress } from './delivery-address.js';
import { deliveryVisit, trackDelivery } from './delivery-activity';
import { CupSizeIcon } from './cup-size-icon';
import { cupVolume } from './cup-sizes.js';
import { CollectionIcon } from './collection-icon';
import { paidAddonCollection } from './paid-addons';

const Context = createContext(null);
export const useShop = () => useContext(Context);
export const href = page => '#/' + page;
export const go = page => { location.hash = '/' + page; };

export function ShopProvider({ children, staff, directory }) {
  const [data, render] = useState(() => {
    let cart = {};
    try { cart = JSON.parse(sessionStorage.getItem('cremoo-cart')) ?? {}; } catch {}
    return { ...initialData, products: [], cart };
  });
  const [session, setSession] = useState(null);
  const [resetSession, setResetSession] = useState(null);
  const [starting, setStarting] = useState(Boolean(supabase));
  const [error, setError] = useState(supabase ? '' : 'Configure a conexão do Supabase na Vercel.');
  const [loaded, setLoaded] = useState(null);
  const [message, tell] = useState('');
  const [cartFeedback, setCartFeedback] = useState(null);
  const current = useRef(data);
  const revision = useRef(0);
  const inFlight = useRef(0);
  const queue = useRef(Promise.resolve(true));
  const epoch = useRef(0);
  const activeUser = useRef(null);
  const requests = useRef(new Map());
  const appliedView = useRef(null);
  const admin = session?.user?.app_metadata?.cremoo_role === 'admin';
  const staffView = Boolean(staff && admin);
  const userId = session?.user.id ?? null;
  const viewKey = (userId ?? '') + (staffView ? ':staff' : ':customer');

  const apply = useCallback(next => {
    current.current = next;
    render(next);
  }, []);

  const reload = useCallback(async ({ conditional = false } = {}) => {
    if (!supabase || inFlight.current || activeUser.current !== userId) return;
    const before = epoch.current;
    const kind = conditional ? 'poll' : 'full';
    const existing = requests.current.get(viewKey);
    if (existing?.epoch === before && (conditional || existing.kind === 'full')) return existing.task;
    if (existing?.epoch === before) await existing.task;
    if (before !== epoch.current || activeUser.current !== userId || inFlight.current) return;
    const replaced = requests.current.get(viewKey);
    if (replaced?.epoch === before && replaced.kind === 'full') return replaced.task;
    const search = new URLSearchParams(staffView ? { view: 'staff', compact: '1' } : {});
    if (conditional && appliedView.current === viewKey) search.set('since', revision.current);
    const record = { epoch: before, kind };
    record.task = (async () => {
      try {
        const next = await cloudRequest('/api/shop' + (search.size ? '?' + search : ''));
        if (before !== epoch.current || inFlight.current || (appliedView.current === viewKey && next.revision < revision.current)) return;
        if (!next.unchanged) {
          const previous = current.current;
          const sameView = appliedView.current === viewKey;
          revision.current = next.revision ?? 0;
          appliedView.current = viewKey;
          apply({ ...initialData, ...next.data, ...(staffView && sameView && { customers: previous.customers }),
            cart: previous.cart, posCart: previous.posCart, posCustomerId: previous.posCustomerId, deliveryAddress: previous.deliveryAddress, session: userId });
        }
        setLoaded(viewKey);
        setError('');
      } catch (failure) {
        if (before === epoch.current && (!conditional || appliedView.current !== viewKey)) setError(failure.message);
      } finally {
        if (requests.current.get(viewKey) === record) requests.current.delete(viewKey);
      }
    })();
    requests.current.set(viewKey, record);
    return record.task;
  }, [apply, staffView, userId, viewKey]);

  useEffect(() => {
    if (!supabase) return;
    const timeout = window.setTimeout(() => {
      setError('O login demorou para responder. Tente novamente.');
      setStarting(false);
    }, 12000);
    const { data: auth } = supabase.auth.onAuthStateChange((event, session) => {
      window.clearTimeout(timeout);
      const userId = session?.user.id ?? null;
      if (userId !== activeUser.current) {
        const previousUser = activeUser.current;
        activeUser.current = userId;
        epoch.current++;
        setLoaded(null);
        setError('');
        apply({
          ...initialData,
          cart: current.current.cart,
          deliveryAddress: previousUser ? null : current.current.deliveryAddress,
          session: userId
        });
      }
      setSession(session);
      if (event === 'PASSWORD_RECOVERY') setResetSession(session?.user.id ?? null);
      if (event === 'SIGNED_OUT' || event === 'USER_UPDATED') setResetSession(null);
      setStarting(false);
    });
    return () => {
      window.clearTimeout(timeout);
      auth.subscription.unsubscribe();
    };
  }, [apply]);

  useEffect(() => {
    if (starting) return;
    const refresh = () => { if (!document.hidden) void reload(); };
    const poll = () => { if (!document.hidden) void reload({ conditional: true }); };
    refresh();
    const timer = window.setInterval(poll, staffView ? 12_000 : 25_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      epoch.current++;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload, staffView, starting]);

  useEffect(() => {
    if (!staffView || !directory || loaded !== viewKey) return;
    let active = true;
    let busy = false;
    async function refresh() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const { customers } = await cloudRequest('/api/shop?view=staff&directory=1');
        if (active && Array.isArray(customers) && activeUser.current === userId) apply({ ...current.current, customers });
      } catch (failure) { if (active) tell(failure.message); }
      finally { busy = false; }
    }
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [apply, directory, loaded, staffView, userId, viewKey]);

  useEffect(() => {
    try { sessionStorage.setItem('cremoo-cart', JSON.stringify(data.cart)); } catch {}
  }, [data.cart]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => tell(''), 3500);
    return () => clearTimeout(timer);
  }, [message]);

  const commitData = useCallback((update, { optimistic = true } = {}) => {
    const previous = current.current;
    const next = update(previous);
    if (!next) return false;
    const shared = ['products', 'ingredients', 'addons', 'orders', 'shift', 'shifts', 'cashMonths', 'movements', 'cashOperations', 'suppliers', 'settings', 'hiddenPosCollections'];
    const patch = Object.fromEntries(shared.filter(key => next[key] !== previous[key]).map(key => [key, next[key]]));
    if (Object.keys(patch).length && !staffView) return false;
    if (!Object.keys(patch).length) {
      apply(next);
      return true;
    }
    if (optimistic) apply(next);
    const ticket = epoch.current;
    inFlight.current++;
    queue.current = queue.current.then(async () => {
      try {
        if (ticket !== epoch.current) return false;
        const saved = await cloudRequest('/api/shop', { action: 'admin', revision: revision.current, patch });
        if (ticket !== epoch.current) return false;
        revision.current = saved.revision;
        if (!optimistic) apply({ ...current.current, ...patch });
        return true;
      } catch (failure) {
        epoch.current++;
        tell(failure.message);
        return false;
      } finally {
        inFlight.current--;
        if (!inFlight.current) void reload();
      }
    });
    return true;
  }, [apply, reload, staffView]);

  const setData = update => commitData(previous => typeof update === 'function' ? update(previous) : update);
  const flushCloud = () => queue.current;

  function changeCart(key, lineKey, change) {
    const existing = current.current;
    const resolve = cart => key === 'cart' ? deliveryCartLines(existing, cart) : cartLines(existing.products, cart, existing.addons);
    const [line] = resolve({ [lineKey]: 1 });
    if (change > 0 && (!line?.active || !line.valid || availableLineStock(existing, line, resolve(existing[key])) < change)) {
      tell('Item ou quantidade indisponível.');
      return false;
    }
    commitData(previous => {
      const cart = { ...previous[key] };
      const next = (cart[lineKey] ?? 0) + change;
      if (next > 0) cart[lineKey] = next;
      else delete cart[lineKey];
      return { ...previous, [key]: cart };
    });
    if (change > 0) setCartFeedback(previous => ({ key, productId: line.id, version: (previous?.version ?? 0) + 1 }));
    if (key === 'cart' && change > 0 && !admin) trackDelivery('cart');
    return true;
  }

  async function checkout(key, options) {
    try {
      if (key === 'cart') {
        const { order } = await cloudRequest('/api/shop', { ...options, action: 'checkout', cart: current.current.cart,
          ...(!admin && { visitId: deliveryVisit() }) });
        commitData(previous => ({ ...previous, cart: {} }));
        void reload();
        return order;
      }
      let result;
      const { posCart, posCustomerId } = current.current;
      const saved = commitData(previous => {
        result = registerOrder(previous, { ...options, items: cartLines(previous.products, previous.posCart, previous.addons) });
        return result.data;
      });
      if (result.error) throw new Error(result.error);
      if (saved && await flushCloud()) return result.order;
      if (saved) commitData(previous => ({ ...previous, posCart, posCustomerId }));
    } catch (failure) {
      if (key === 'cart') {
        void reload();
        throw failure;
      }
      tell(failure.message);
    }
    return undefined;
  }

  const customer = data.customers.find(person => person.id === data.session);
  const deliveryAddress = customer?.deliveryAddress ?? (customer?.address || data.deliveryAddress);
  async function updateProfile(fields) {
    const { error } = await supabase.auth.updateUser({ data: fields });
    if (error) throw new Error('Não foi possível salvar o perfil.');
    if (Object.hasOwn(fields, 'deliveryAddress')) setData(previous => ({ ...previous, deliveryAddress: null }));
    await reload();
  }
  async function saveAddress(value) {
    const deliveryAddress = normalizeDeliveryAddress(value);
    if (!deliveryAddress) throw new Error('Confira a rua, o número, o bairro, a cidade, a UF e o CEP informado.');
    if (session) await updateProfile({ address: deliveryAddressText(deliveryAddress), deliveryAddress });
    else setData(previous => ({ ...previous, deliveryAddress }));
  }
  async function signOut() {
    await signOutFromDevice();
    commitData(previous => ({ ...previous, deliveryAddress: null, cart: {} }));
  }

  return <Context.Provider value={{ data, setData, commitData, tell, changeCart, checkout, customer, deliveryAddress, saveAddress, cartFeedback,
    admin, signedIn: Boolean(session), authReady: !starting, starting: starting || (Boolean(supabase) && !error && loaded !== viewKey),
    error, reload, flushCloud, updateProfile, signOut, resetSession }}>
    {children}
    <div role="status" className={message ? 'toast visible' : 'toast'}>{message}</div>
  </Context.Provider>;
}

export function ProductPhoto({ photo, fallback }) {
  const bundled = typeof photo === 'string' && /^\/art\/(?:[\w-]+\/)*[\w.-]+\.(?:webp|png|jpe?g|avif)$/i.test(photo);
  if (typeof photo !== 'string' || (!bundled && !/^(data:image\/|https:\/\/)/i.test(photo))) {
    return <div className="product-photo placeholder" aria-hidden="true">{fallback ?? <IceCream size={50} />}</div>;
  }
  return <img className="product-photo" src={photo} alt="" loading="lazy" decoding="async" />;
}

export function Brand({ settings, linked = true, onRed = false }) {
  const asset = onRed
    ? { src: '/art/cremoo-logo-web-vermelho.png', width: 560, height: 187 }
    : { src: '/art/cremoo-logo-web-creme.png', width: 560, height: 187 };
  const logo = settings.name === 'CREMOO' ? <img {...asset} alt="CREMOO" /> : settings.name;
  return linked ? <a className="brand" href={href('delivery')} aria-label={`${settings.name} · Loja online`}>{logo}</a>
    : <span className="brand">{logo}</span>;
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function Dialog({ title, close, children, wide, className = '' }) {
  const { message } = useShop();
  const titleId = useId();
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog className={`motion-dialog${wide ? ' dialog-wide' : ''} ${className}`} ref={ref} aria-labelledby={titleId} onCancel={close}>
    <header className="row between"><h2 id={titleId}>{title}</h2><button className="icon" type="button" aria-label="Fechar" onClick={close}><X size={21} /></button></header>
    {children}
    {message && <p className="dialog-feedback" role="status">{message}</p>}
  </dialog>;
}

export function Basket({ cartKey }) {
  const { data, changeCart } = useShop();
  const delivery = cartKey === 'cart';
  const lines = delivery ? deliveryCartLines(data) : cartLines(data.products, data[cartKey], data.addons);
  if (!lines.length) return <Empty>Seu pedido está vazio.</Empty>;
  const unavailable = <small className="error">Opções indisponíveis. Remova e adicione novamente.</small>;
  return <>
    <div className="basket-lines">{lines.map(item => <div className={delivery ? 'basket-line basket-line-delivery' : 'row between basket-line'} key={item.key}>
      {delivery ? <>
        <BasketItemDetails item={item} />
        {(!item.valid || !item.active) && unavailable}
        <strong className="basket-line-price">{money(item.price * item.qty)}</strong>
      </> : <div><b>{item.name}</b><ItemChoices choices={item.choices} /><small>{money(item.price * item.qty)}</small>{!item.valid && unavailable}</div>}
      <div className="quantity">
        <button className="icon" aria-label={`Diminuir ${item.name}`} onClick={() => changeCart(cartKey, item.key, -1)}><Minus /></button>
        <span key={item.qty} className="motion-count">{item.qty}</span>
        <button className="icon" aria-label={`Aumentar ${item.name}`} disabled={!item.active || !item.valid || !availableLineStock(data, item, lines)} onClick={() => changeCart(cartKey, item.key, 1)}><Plus /></button>
      </div>
    </div>)}</div>
    <div className="row between total"><span>Subtotal · {quantity(lines)} un.</span><strong>{money(subtotal(lines))}</strong></div>
  </>;
}

export function BasketItemDetails({ item, showQuantity = false }) {
  const size = item.selectedSize;
  const addons = size ? item.choices.slice(1) : item.choices;
  return <div className="basket-item-details">
    <ProductPhoto photo={item.photo} fallback={item.standaloneAddonId ? <CollectionIcon name={paidAddonCollection} /> : undefined} />
    <div className="basket-item-copy">
      <b>{showQuantity && `${item.qty}× `}{item.name}</b>
      {item.standaloneAddonId && <small className="basket-item-addons">Porção avulsa</small>}
      {size && <span className="basket-item-size"><CupSizeIcon volume={cupVolume(size)} />{size.name}</span>}
      {addons.length > 0 && <small className="basket-item-addons"><b>Opções:</b> {addons.join(' · ')}</small>}
      {item.addonSurcharge > 0 && <small className="basket-item-addons">Adicionais excedentes: + {money(item.addonSurcharge)} por unidade</small>}
    </div>
  </div>;
}

export function ItemChoices({ choices }) {
  return choices?.length ? <small className="item-choices">{choices.join(' · ')}</small> : null;
}
