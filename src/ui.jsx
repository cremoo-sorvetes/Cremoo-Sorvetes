import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { IceCream, Minus, Plus, X } from '@phosphor-icons/react';
import { cartLines, initialData, money, quantity, readData, registerOrder, reservedQuantity, storageKey, subtotal } from './store';
import { cloudEnabled, cloudRequest, supabase } from './cloud-client';

const Context = createContext(null);
export const useShop = () => useContext(Context);
export const href = page => '#/' + page;
export const go = page => { location.hash = '/' + page; };

export function ShopProvider({ children, staff }) {
  return cloudEnabled ? <CloudShopProvider staff={staff}>{children}</CloudShopProvider> : <LocalShopProvider>{children}</LocalShopProvider>;
}

function LocalShopProvider({ children }) {
  const [data, setData] = useState(readData);
  const [message, tell] = useState('');
  const [cartFeedback, setCartFeedback] = useState(null);
  const syncedData = useRef(data);
  useEffect(() => {
    function sync(event) {
      if (event.storageArea !== localStorage || (event.key !== storageKey && event.key !== null)) return;
      const latest = readData();
      syncedData.current = latest;
      setData(latest);
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useEffect(() => {
    if (data === syncedData.current) return;
    try { localStorage.setItem(storageKey, JSON.stringify(data)); }
    catch { tell('O navegador não conseguiu salvar os dados locais.'); }
  }, [data]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => tell(''), 3500);
    return () => clearTimeout(timer);
  }, [message]);

  function changeCart(key, lineKey, change) {
    const lines = cartLines(data.products, data[key], data.addons);
    let addedProductId;
    if (change > 0) {
      const [line] = cartLines(data.products, { [lineKey]: 1 }, data.addons);
      if (!line?.active || !line.valid || reservedQuantity(lines, line.id) + change > line.stock) {
        tell('Item ou quantidade indisponível. Confira as opções e o estoque.');
        return false;
      }
      addedProductId = line.id;
    }
    setData(current => {
      const cart = { ...current[key] };
      const next = (cart[lineKey] ?? 0) + change;
      if (next > 0) cart[lineKey] = next;
      else delete cart[lineKey];
      return { ...current, [key]: cart };
    });
    if (addedProductId) setCartFeedback(previous => ({
      key, productId: addedProductId, version: (previous?.version ?? 0) + 1
    }));
    return true;
  }

  function checkout(key, options) {
    if (options.onlineId) {
      let result;
      const saved = commitData(current => {
        result = registerOrder(current, { ...options, items: cartLines(current.products, current[key], current.addons) });
        return result.data;
      });
      if (result?.error) return tell(result.error);
      if (saved) return result.order;
      return undefined;
    }
    const result = registerOrder(data, { ...options, items: cartLines(data.products, data[key], data.addons) });
    if (result.error) return tell(result.error);
    setData(result.data);
    return result.order;
  }

  const commitData = useCallback(update => {
    const next = update(readData());
    if (!next) return false;
    try { localStorage.setItem(storageKey, JSON.stringify(next)); }
    catch { tell('O navegador não conseguiu salvar os dados locais.'); return false; }
    syncedData.current = next;
    setData(next);
    return true;
  }, []);

  const customer = data.customers.find(person => person.id === data.session);
  const address = customer ? customer.address ?? '' : data.address;
  function saveAddress(value) {
    setData(current => customer
      ? { ...current, customers: current.customers.map(person => person.id === customer.id ? { ...person, address: value } : person) }
      : { ...current, address: value });
  }

  return <Context.Provider value={{ data, setData, commitData, tell, message, changeCart, checkout, customer, address, saveAddress, cartFeedback }}>
    {children}
    <div role="status" className={message ? 'toast visible' : 'toast'}>{message}</div>
  </Context.Provider>;
}

function CloudShopProvider({ children, staff }) {
  const [data, render] = useState(() => {
    let cart = {};
    try { cart = JSON.parse(sessionStorage.getItem('cremoo-cart')) ?? {}; } catch {}
    return { ...initialData, products: [], cart };
  });
  const [session, setSession] = useState(null);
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
  const admin = session?.user?.app_metadata?.cremoo_role === 'admin';
  const staffView = Boolean(staff && admin);
  const viewKey = (session?.user.id ?? '') + (staffView ? ':staff' : ':customer');

  const apply = useCallback(next => {
    current.current = next;
    render(next);
  }, []);

  const reload = useCallback(async () => {
    if (!supabase || inFlight.current) return;
    const before = epoch.current;
    try {
      const next = await cloudRequest('/api/shop' + (staffView ? '?view=staff' : ''));
      if (before !== epoch.current || inFlight.current) return;
      revision.current = next.revision ?? 0;
      apply({ ...initialData, ...next.data, cart: current.current.cart, posCart: current.current.posCart,
        posCustomerId: current.current.posCustomerId, address: current.current.address, session: session?.user.id ?? null });
      setLoaded(viewKey);
      setError('');
    } catch (failure) { if (before === epoch.current) setError(failure.message); }
  }, [apply, session?.user.id, staffView, viewKey]);

  useEffect(() => {
    if (!supabase) return;
    const { data: auth } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setStarting(false);
    });
    return () => auth.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (starting) return;
    reload();
    const timer = window.setInterval(reload, 8000);
    window.addEventListener('focus', reload);
    return () => {
      epoch.current++;
      window.clearInterval(timer);
      window.removeEventListener('focus', reload);
    };
  }, [reload, starting]);

  useEffect(() => {
    try { sessionStorage.setItem('cremoo-cart', JSON.stringify(data.cart)); } catch {}
  }, [data.cart]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => tell(''), 3500);
    return () => clearTimeout(timer);
  }, [message]);

  const commitData = useCallback(update => {
    const previous = current.current;
    const next = update(previous);
    if (!next) return false;
    const shared = ['products', 'addons', 'orders', 'shift', 'shifts', 'cashMonths', 'movements', 'cashOperations', 'suppliers', 'settings'];
    const patch = Object.fromEntries(shared.filter(key => next[key] !== previous[key]).map(key => [key, next[key]]));
    if (Object.keys(patch).length && !staffView) return false;
    apply(next);
    if (!Object.keys(patch).length) return true;
    const ticket = epoch.current;
    inFlight.current++;
    queue.current = queue.current.then(async () => {
      try {
        if (ticket !== epoch.current) return false;
        const saved = await cloudRequest('/api/shop', { action: 'admin', revision: revision.current, patch });
        revision.current = saved.revision;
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
    const [line] = cartLines(existing.products, { [lineKey]: 1 }, existing.addons);
    if (change > 0 && (!line?.active || !line.valid || reservedQuantity(cartLines(existing.products, existing[key], existing.addons), line.id) + change > line.stock)) {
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
    return true;
  }

  async function checkout(key, options) {
    try {
      if (key === 'cart') {
        const { order } = await cloudRequest('/api/shop', { ...options, action: 'checkout', cart: current.current.cart });
        commitData(previous => ({ ...previous, cart: {} }));
        await reload();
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
    } catch (failure) { tell(failure.message); }
    return undefined;
  }

  const customer = data.customers.find(person => person.id === data.session);
  const address = customer?.address || data.address;
  async function updateProfile(fields) {
    const { error } = await supabase.auth.updateUser({ data: fields });
    if (error) throw new Error('Não foi possível salvar o perfil.');
    await reload();
  }
  function saveAddress(value) {
    if (session) void updateProfile({ address: value }).catch(failure => tell(failure.message));
    else commitData(previous => ({ ...previous, address: value }));
  }

  return <Context.Provider value={{ data, setData, commitData, tell, changeCart, checkout, customer, address, saveAddress, cartFeedback,
    cloud: true, admin, starting: starting || (Boolean(supabase) && !error && loaded !== viewKey), error, reload, flushCloud, updateProfile }}>
    {children}
    <div role="status" className={message ? 'toast visible' : 'toast'}>{message}</div>
  </Context.Provider>;
}

export function ProductPhoto({ photo }) {
  if (!photo) return <div className="product-photo placeholder" aria-hidden="true"><IceCream size={50} /></div>;
  const uploaded = photo.startsWith('data:image/');
  return <img className={uploaded ? 'product-photo' : `product-photo photo-${photo}`} src={uploaded ? photo : `/art/${photo}.png`} alt="" />;
}

export function Brand({ settings, linked = true }) {
  const logo = settings.name === 'CREMOO' ? <img src="/art/cremoo-logo-v2.png" width="2280" height="686" alt="CREMOO" /> : settings.name;
  return linked ? <a className="brand" href={href('delivery')} aria-label={`${settings.name} · Loja online`}>{logo}</a>
    : <span className="brand">{logo}</span>;
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function Dialog({ title, close, children, wide, className = '' }) {
  const { message } = useShop();
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog className={`motion-dialog${wide ? ' dialog-wide' : ''} ${className}`} ref={ref} aria-labelledby="dialog-title" onCancel={close}>
    <header className="row between"><h2 id="dialog-title">{title}</h2><button className="icon" type="button" aria-label="Fechar" onClick={close}><X size={21} /></button></header>
    {children}
    {message && <p className="dialog-feedback" role="status">{message}</p>}
  </dialog>;
}

export function Basket({ cartKey }) {
  const { data, changeCart } = useShop();
  const lines = cartLines(data.products, data[cartKey], data.addons);
  if (!lines.length) return <Empty>Seu pedido está vazio.</Empty>;
  return <>
    <div className="basket-lines">{lines.map(item => <div className="row between basket-line" key={item.key}>
      <div><b>{item.name}</b><ItemChoices choices={item.choices} /><small>{money(item.price * item.qty)}</small>{!item.valid && <small className="error">Opções indisponíveis. Remova e adicione novamente.</small>}</div>
      <div className="quantity">
        <button className="icon" aria-label={`Diminuir ${item.name}`} onClick={() => changeCart(cartKey, item.key, -1)}><Minus /></button>
        <span key={item.qty} className="motion-count">{item.qty}</span>
        <button className="icon" aria-label={`Aumentar ${item.name}`} disabled={reservedQuantity(lines, item.id) >= item.stock || !item.active || !item.valid} onClick={() => changeCart(cartKey, item.key, 1)}><Plus /></button>
      </div>
    </div>)}</div>
    <div className="row between total"><span>Subtotal · {quantity(lines)} un.</span><strong>{money(subtotal(lines))}</strong></div>
  </>;
}

export function ItemChoices({ choices }) {
  return choices?.length ? <small className="item-choices">{choices.join(' · ')}</small> : null;
}
