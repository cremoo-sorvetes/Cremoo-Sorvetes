import React, { createContext, useCallback, useContext, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react';
import { IceCream, Minus, Plus, X } from '@phosphor-icons/react';
import { deliveryCartLines, initialData, money, posCartLines, quantity, registerOrder, subtotal } from './store';
import { availableLineStock } from './recipe-stock.js';
import { cloudRequest, signOutFromDevice, supabase } from './cloud-client';
import { deliveryAddressText, normalizeDeliveryAddress } from './delivery-address.js';
import { deliveryVisit, trackDelivery } from './delivery-activity';
import { CupSizeIcon } from './cup-size-icon';
import { cupVolume } from './cup-sizes.js';
import { CollectionIcon } from './collection-icon';
import { paidAddonCollection } from './paid-addons';
import { validCatalogSignal } from './shop-realtime';
import { brandLogo, brandName, brandText } from './brand.js';
import { desktopTerminal } from './terminal-client.js';
import { appearanceMode } from './appearance';

const Context = createContext(null);
export const useShop = () => useContext(Context);
export const href = page => '#/' + page;
export const go = page => { location.hash = '/' + page; };

export function useShopResource(scope, read, enabled = true, fallbackMs = 60_000) {
  const { subscribeShopChanges } = useShop();
  const refresh = useEffectEvent(read);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let busy = false;
    let queued = false;
    async function run() {
      if (busy) { queued = true; return; }
      busy = true;
      do {
        queued = false;
        try { await refresh(() => active); } catch { /* The next refresh retries a transient failure. */ }
      } while (active && queued);
      busy = false;
    }
    const wake = () => { if (!document.hidden) void run(); };
    const unsubscribe = scope.split(' ').map(topic => subscribeShopChanges(topic, run));
    const timer = window.setInterval(wake, fallbackMs);
    window.addEventListener('focus', wake);
    window.addEventListener('online', wake);
    void run();
    return () => {
      active = false;
      for (const stop of unsubscribe) stop();
      window.clearInterval(timer);
      window.removeEventListener('focus', wake);
      window.removeEventListener('online', wake);
    };
  }, [scope, enabled, fallbackMs, subscribeShopChanges]);
}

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
  const [deliveryOpen, setDeliveryOpen] = useState(null);
  const [message, tell] = useState('');
  const [cartFeedback, setCartFeedback] = useState(null);
  const [realtime, setRealtime] = useState(null);
  const current = useRef(data);
  const revision = useRef(0);
  const inFlight = useRef(0);
  const terminalAttempt = useRef(null);
  const cashAttempt = useRef(null);
  const queue = useRef(Promise.resolve(true));
  const epoch = useRef(0);
  const activeUser = useRef(null);
  const requests = useRef(new Map());
  const appliedView = useRef(null);
  const subscribers = useRef(new Map());
  const liveState = useRef(false);
  const admin = session?.user?.app_metadata?.cremoo_role === 'admin';
  const operator = Boolean(desktopTerminal && session?.user?.app_metadata?.cremoo_role === 'pos_operator');
  const staffView = Boolean(staff && (admin && !desktopTerminal || operator));
  const userId = session?.user.id ?? null;
  const viewKey = (userId ?? '') + (staffView ? ':staff' : ':customer');
  const connection = realtime?.viewKey === viewKey ? realtime : null;
  const mode = appearanceMode(data.settings.appearanceMode);
  useLayoutEffect(() => { document.documentElement.dataset.uiMode = mode; }, [mode]);

  const subscribeShopChanges = useCallback((scope, listener) => {
    const listeners = subscribers.current.get(scope) ?? new Set();
    subscribers.current.set(scope, listeners);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) subscribers.current.delete(scope);
    };
  }, []);

  const apply = useCallback(next => {
    current.current = next;
    render(next);
  }, []);

  const reload = useCallback(async ({ conditional = false, afterCurrent = false, background = false } = {}) => {
    if (!supabase || inFlight.current || activeUser.current !== userId) return;
    const before = epoch.current;
    const kind = conditional ? 'poll' : 'full';
    const existing = requests.current.get(viewKey);
    if (!afterCurrent && existing?.epoch === before && (conditional || existing.kind === 'full')) return existing.task;
    if (existing?.epoch === before) await existing.task;
    if (before !== epoch.current || activeUser.current !== userId || inFlight.current) return;
    const replaced = requests.current.get(viewKey);
    if (replaced?.epoch === before && replaced.kind === 'full') return replaced.task;
    const search = new URLSearchParams(staffView ? { view: 'staff', compact: '1' } : {});
    const guestAddress = !staffView && !userId && current.current.deliveryAddress;
    if (guestAddress?.city && guestAddress.state) {
      search.set('city', guestAddress.city);
      search.set('uf', guestAddress.state);
    }
    if (conditional && appliedView.current === viewKey) search.set('since', revision.current);
    const record = { epoch: before, kind };
    record.task = (async () => {
      try {
        if (operator) {
          const registration = await cloudRequest('/api/terminals', { action: 'presence', label: desktopTerminal.label });
          if (before !== epoch.current || activeUser.current !== userId) return;
          if (registration.status !== 'active') throw new Error(registration.status === 'blocked'
            ? 'Este computador foi bloqueado. Fale com o administrador.'
            : 'Solicitação enviada. O administrador pode autorizar este computador em Lojas, na lista Computadores sem loja.');
        }
        const next = await cloudRequest('/api/shop' + (search.size ? '?' + search : ''));
        if (before !== epoch.current || inFlight.current || (appliedView.current === viewKey && next.revision < revision.current)) return;
        if (!next.unchanged) {
          setDeliveryOpen(next.data.settings.deliveryOpen !== false);
          if (next.realtime) setRealtime(previous => previous?.viewKey === viewKey
            && JSON.stringify(previous.topics) === JSON.stringify(next.realtime) ? previous : { viewKey, topics: next.realtime });
          const previous = current.current;
          const sameView = appliedView.current === viewKey;
          const changedCashScope = operator && previous.settings.cashScopeId !== next.data.settings.cashScopeId;
          revision.current = next.revision ?? 0;
          appliedView.current = viewKey;
          apply({ ...initialData, ...next.data, ...(staffView && sameView && { customers: previous.customers }),
            cart: previous.cart, posCart: changedCashScope ? {} : previous.posCart, posCustomerId: changedCashScope ? null : previous.posCustomerId,
            deliveryAddress: previous.deliveryAddress, session: userId });
        }
        setLoaded(viewKey);
        setError('');
      } catch (failure) {
        if (before === epoch.current && (operator || !(conditional || background) || appliedView.current !== viewKey)) setError(failure.message);
      } finally {
        if (requests.current.get(viewKey) === record) requests.current.delete(viewKey);
      }
    })();
    requests.current.set(viewKey, record);
    return record.task;
  }, [apply, operator, staffView, userId, viewKey]);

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
          settings: { ...initialData.settings, appearanceMode: current.current.settings.appearanceMode },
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
    let round = 0;
    const poll = () => { if (!document.hidden) void reload({ conditional: liveState.current && ++round % 5 !== 0, background: true }); };
    refresh();
    const timer = window.setInterval(poll, operator ? 9000 : staffView ? 12000 : 25000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      epoch.current++;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [operator, reload, staffView, starting]);

  useEffect(() => {
    if (!connection || !supabase) return;
    const { catalog, catalogKey, staff: staffChannel, customer: customerChannel } = connection.topics;
    let active = true;
    let timer;
    const seen = new Map();
    const pending = new Set();
    const channels = [catalog, staffChannel, customerChannel].filter(Boolean);
    const joined = new Set();
    function schedule(scopes) {
      if (!active) return;
      for (const scope of scopes) pending.add(scope);
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        const scopes = [...pending];
        pending.clear();
        if (scopes.includes('shop')) void reload({ afterCurrent: true, background: true });
        for (const scope of scopes) for (const listener of subscribers.current.get(scope) ?? []) void listener();
      }, 90);
    }
    const subscriptions = channels.map(topic => supabase.channel(topic).on('broadcast', { event: 'changed' }, async ({ payload }) => {
      if (topic === catalog) {
        if (!await validCatalogSignal(topic, catalogKey, payload) || seen.has(payload.nonce)) return;
        for (const [nonce, stamp] of seen) if (Date.now() - stamp > 60_000) seen.delete(nonce);
        seen.set(payload.nonce, payload.stamp);
        schedule(payload.scope === 'pricing' ? ['shop', 'pricing'] : ['shop']);
      } else if (Array.isArray(payload?.scopes)) schedule(payload.scopes);
    }).subscribe(status => {
      if (!active) return;
      if (status === 'SUBSCRIBED') {
        joined.add(topic);
        schedule(['shop', ...subscribers.current.keys()]);
      } else if (['CLOSED', 'TIMED_OUT', 'CHANNEL_ERROR'].includes(status)) joined.delete(topic);
      liveState.current = joined.size === channels.length;
    }));
    return () => {
      active = false;
      liveState.current = false;
      window.clearTimeout(timer);
      for (const channel of subscriptions) void supabase.removeChannel(channel);
    };
  }, [connection, reload]);

  useEffect(() => {
    if (!staffView || !directory || loaded !== viewKey) return;
    let active = true;
    let busy = false;
    let pending = false;
    async function refresh() {
      if (busy) { pending = true; return; }
      busy = true;
      do {
        pending = false;
        try {
          const { customers } = await cloudRequest('/api/shop?view=staff&directory=1');
          if (active && Array.isArray(customers) && activeUser.current === userId) apply({ ...current.current, customers });
        } catch (failure) { if (active) tell(failure.message); }
      } while (active && pending);
      busy = false;
    }
    const unsubscribe = subscribeShopChanges('directory', refresh);
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => { active = false; unsubscribe(); window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [apply, directory, loaded, staffView, userId, viewKey, subscribeShopChanges]);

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
    if (Object.keys(patch).length && (!staffView || operator)) return false;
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
  }, [apply, operator, reload, staffView]);

  const setData = update => commitData(previous => typeof update === 'function' ? update(previous) : update);
  const flushCloud = () => queue.current;

  function changeCart(key, lineKey, change) {
    const existing = current.current;
    const resolve = cart => key === 'cart' ? deliveryCartLines(existing, cart) : posCartLines(existing, cart);
    const [line] = resolve({ [lineKey]: 1 });
    if (change > 0 && (!line?.active || !line.valid
      || !(operator && key === 'posCart') && availableLineStock(existing, line, resolve(existing[key])) < change)) {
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
      if (operator) {
        const state = current.current;
        const sale = { ...options, action: 'terminal-sale', cart: state.posCart,
          shiftId: state.shift?.id, expectedTotal: subtotal(posCartLines(state)) - options.discount };
        const signature = JSON.stringify([state.session, sale]);
        if (terminalAttempt.current?.signature !== signature) terminalAttempt.current = { signature, id: crypto.randomUUID() };
        const { order } = await cloudRequest('/api/shop', { ...sale, id: terminalAttempt.current.id });
        terminalAttempt.current = null;
        commitData(previous => ({ ...previous, posCart: {}, posCustomerId: null }));
        await reload({ afterCurrent: true });
        return order;
      }
      let result;
      const { posCart, posCustomerId } = current.current;
      const saved = commitData(previous => {
        result = registerOrder(previous, { ...options, items: posCartLines(previous) });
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
    await Promise.all([reload({ afterCurrent: true }), cloudRequest('/api/shop', { action: 'profile-changed' }).catch(() => {})]);
  }
  async function saveMarketingPreferences(marketing) {
    const { marketing: saved } = await cloudRequest('/api/shop', { action: 'marketing-preferences', marketing });
    if (activeUser.current !== userId || !userId) throw new Error('Sua sessão mudou. Entre novamente.');
    // Ignore profile snapshots requested before the write was confirmed.
    epoch.current++;
    apply({ ...current.current, customers: current.current.customers.map(person =>
      person.id === userId ? { ...person, marketing: saved } : person) });
    return saved;
  }
  async function saveAddress(value) {
    const deliveryAddress = normalizeDeliveryAddress(value);
    if (!deliveryAddress) throw new Error('Confira a rua, o número, o bairro, a cidade, a UF e o CEP informado.');
    if (session) await updateProfile({ address: deliveryAddressText(deliveryAddress), deliveryAddress });
    else {
      setData(previous => ({ ...previous, deliveryAddress }));
      await reload({ afterCurrent: true, background: true });
    }
  }
  async function signOut() {
    await signOutFromDevice();
    commitData(previous => ({ ...previous, deliveryAddress: null, cart: {} }));
  }

  async function runTerminalOperation(operation, fields) {
    const body = { ...fields, action: 'terminal-operation', operation, shiftId: current.current.shift?.id,
      storeId: current.current.settings.cashScopeId };
    const signature = JSON.stringify([current.current.session, body]);
    if (cashAttempt.current?.signature !== signature) cashAttempt.current = { signature, id: crypto.randomUUID() };
    const result = await cloudRequest('/api/shop', { ...body, id: cashAttempt.current.id });
    cashAttempt.current = null;
    await reload({ afterCurrent: true });
    return result;
  }

  return <Context.Provider value={{ data, setData, commitData, tell, changeCart, checkout, customer, deliveryAddress, saveAddress, cartFeedback,
    admin, operator, runTerminalOperation, signedIn: Boolean(session), authReady: !starting, starting: starting || (Boolean(supabase) && !error && loaded !== viewKey),
    deliveryOpen, error, reload, flushCloud, updateProfile, saveMarketingPreferences, signOut, resetSession, subscribeShopChanges }}>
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

export function Brand({ settings, linked = true }) {
  const name = brandText(settings.name);
  const logo = name === brandName
    ? <img src={brandLogo} width="640" height="212" alt="MooBerry Sorvetes" />
    : name;
  return linked ? <a className="brand" href={href('delivery')} aria-label={`${name} · Loja online`}>{logo}</a>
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
  const { data, changeCart, operator } = useShop();
  const delivery = cartKey === 'cart';
  const lines = delivery ? deliveryCartLines(data) : posCartLines(data);
  if (!lines.length) return <Empty>Seu pedido está vazio.</Empty>;
  const unavailable = <small className="error">Opções indisponíveis. Remova e adicione novamente.</small>;
  return <>
    <div className="basket-lines">{lines.map(item => <div className={delivery ? 'basket-line basket-line-delivery' : 'row between basket-line'} key={item.key}>
      {delivery ? <>
        <BasketItemDetails item={item} />
        {(!item.valid || !item.active) && unavailable}
        <strong className="basket-line-price">{money(item.price * item.qty)}</strong>
      </> : <div><b>{item.name}</b><ItemChoices choices={item.choices} /><small>{money(item.price * item.qty)}</small>{(!item.valid || !item.active) && unavailable}</div>}
      <div className="quantity">
        <button className="icon" aria-label={`Diminuir ${item.name}`} onClick={() => changeCart(cartKey, item.key, -1)}><Minus /></button>
        <span key={item.qty} className="motion-count">{item.qty}</span>
        <button className="icon" aria-label={`Aumentar ${item.name}`} disabled={!item.active || !item.valid || (delivery || !operator) && !availableLineStock(data, item, lines)} onClick={() => changeCart(cartKey, item.key, 1)}><Plus /></button>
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
