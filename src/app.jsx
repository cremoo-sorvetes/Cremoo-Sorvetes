import React, { lazy, startTransition, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ShopProvider, go, href, useShop } from './ui';
import { LoadingScreen } from './loading-screen';
import { DeliveryCurtain } from './delivery-curtain';
import { settingsSections } from './settings-sections';
import { observeDelivery, trackDelivery } from './delivery-activity';
import { brandName } from './brand.js';
import './app.css';
import './mooberry.css';
import './motion.css';

const route = (load, name) => lazy(() => load().then(module => ({ default: module[name] })));
const loadCustomer = () => import('./customer');
const loadAdmin = () => import('./admin');
const loadInventory = () => import('./inventory');
const loadMenu = () => import('./menu-admin');
const Account = route(loadCustomer, 'Account');
const Cart = route(loadCustomer, 'Cart');
const Catalog = route(loadCustomer, 'Catalog');
const CustomerShell = route(loadCustomer, 'CustomerShell');
const AdminShell = route(loadAdmin, 'AdminShell');
const DeliveryChime = route(() => import('./delivery-chime'), 'DeliveryChime');
const DeliveryPaymentSync = route(() => import('./delivery-payment.jsx'), 'DeliveryPaymentSync');
const Orders = route(loadAdmin, 'Orders');
const Reports = route(loadAdmin, 'Reports');
const Inventory = route(loadInventory, 'Inventory');
const customer = {
  delivery: <Catalog />, search: <Catalog searching />,
  history: React.createElement(route(loadCustomer, 'History')), profile: React.createElement(route(loadCustomer, 'Profile')),
  signup: <Account signup />, login: <Account />, recover: <Account recovery />, cart: <Cart />, checkout: <Cart paying />
};
const Settings = lazy(() => import('./settings'));
const admin = {
  finance: <Reports dashboard />, reports: <Reports />, orders: <Orders />, 'delivery-orders': <Orders initialChannel="Delivery" />,
  cash: React.createElement(route(() => import('./cash'), 'Cash')),
  pos: React.createElement(route(loadAdmin, 'Pos')), clients: React.createElement(route(() => import('./partners-ui'), 'Clients')),
  menu: React.createElement(route(loadMenu, 'MenuAdmin')), inventory: <Inventory />, alerts: <Inventory alerts />,
  suppliers: React.createElement(route(loadInventory, 'Suppliers')), addons: React.createElement(route(() => import('./product-options'), 'Addons')),
  'pos-collections': React.createElement(route(loadMenu, 'PosCollections')),
  ...Object.fromEntries(settingsSections.map(([page]) => [page,
    <Settings page={page} />
  ]))
};
const currentPage = () => location.hash.replace(/^#\/?/, '') || 'delivery';

function App() {
  const [page, setPage] = useState(currentPage);
  const isAdmin = Object.hasOwn(admin, page);
  const update = useEffectEvent(() => {
    const nextPage = currentPage();
    const renderPage = () => setPage(nextPage);
    if (isAdmin === Object.hasOwn(admin, nextPage)) {
      startTransition(renderPage);
    } else if (document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.startViewTransition(() => flushSync(renderPage));
    } else {
      renderPage();
    }
  });
  useEffect(() => {
    const onHashChange = () => update();
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [page]);
  const directory = ['pos', 'orders', 'delivery-orders', 'clients', 'settings-marketing'].includes(page);
  return <ShopProvider staff={isAdmin} directory={directory}><ShopScreen page={page} isAdmin={isAdmin} /></ShopProvider>;
}

function StorefrontLoading() {
  return <main id="content" className="shop-loading">
    <p className="shop-loading-feedback" role="status">Carregando a loja…</p>
  </main>;
}

function ShopScreen({ page, isAdmin }) {
  const { data, deliveryOpen, admin: authorized, signedIn, authReady, starting, error, reload, signOut, tell, resetSession } = useShop();
  const [deliveryPlaybackDone, setDeliveryPlaybackDone] = useState(false);
  const [deliveryOpened, setDeliveryOpened] = useState(false);
  const [deliveryIntroDismissed, setDeliveryIntroDismissed] = useState(false);
  const [desktop] = useState(() => window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  const [desktopOpeningDone, setDesktopOpeningDone] = useState(false);
  const isDelivery = Object.hasOwn(customer, page);
  const shopClosed = deliveryOpen === false;
  const hasAvailability = deliveryOpen !== null;
  const shopping = ['delivery', 'search', 'cart', 'checkout'].includes(page);
  const accountPage = ['login', 'signup', 'recover'].includes(page) || (isAdmin && !authorized);
  const finishDeliveryPlayback = useCallback(() => setDeliveryPlaybackDone(true), []);
  const dismissDeliveryIntro = useCallback(() => setDeliveryIntroDismissed(true), []);
  const finishDesktopOpening = useCallback(() => setDesktopOpeningDone(true), []);

  useEffect(() => {
    document.title = isAdmin ? brandName + ' · Painel da loja' : brandName + ' Sorvetes · Delivery';
  }, [isAdmin]);

  useEffect(() => {
    if (isDelivery) void loadCustomer().catch(() => {});
  }, [isDelivery]);
  useEffect(() => {
    if (isDelivery && deliveryPlaybackDone && !deliveryOpened && (!starting || accountPage)) {
      startTransition(() => setDeliveryOpened(true));
    }
  }, [isDelivery, deliveryPlaybackDone, deliveryOpened, starting, accountPage]);
  useLayoutEffect(() => {
    if (!isDelivery || !shopClosed) return;
    setDeliveryIntroDismissed(true);
    setDeliveryOpened(true);
  }, [isDelivery, shopClosed]);
  useEffect(() => {
    if (isDelivery && authReady && !authorized) return observeDelivery();
  }, [isDelivery, authReady, authorized]);
  useEffect(() => {
    if (isDelivery && deliveryOpened && deliveryOpen && authReady && !authorized) trackDelivery('opened');
  }, [isDelivery, deliveryOpened, deliveryOpen, authReady, authorized]);
  useEffect(() => {
    if (!isAdmin) return;
    if (authorized) void loadAdmin().catch(() => {});
    else if (!starting) void loadCustomer().catch(() => {});
  }, [authorized, isAdmin, starting]);
  useEffect(() => {
    if (resetSession && page !== 'recover') go('recover');
  }, [resetSession, page]);

  if (isAdmin && desktop && !desktopOpeningDone) {
    return <LoadingScreen key="desktop-opening" settings={data.settings} onComplete={finishDesktopOpening} />;
  }
  const Shell = isAdmin && authorized ? AdminShell : CustomerShell;
  const content = isAdmin ? admin[page] : Object.hasOwn(customer, page) ? customer[page] : (
    <section className="panel"><h1>Página não encontrada</h1><a href={href('delivery')}>Voltar ao cardápio</a></section>
  );
  const fallback = isAdmin ? <LoadingScreen settings={data.settings} staticOnly /> : <StorefrontLoading />;
  const screen = starting && !accountPage ? fallback : <>
    <Suspense>{signedIn && data.orders.some(order => ['pending', 'starting'].includes(order.onlinePayment?.state)) && <DeliveryPaymentSync />}
      {isAdmin && authorized && <DeliveryChime />}</Suspense>
    <Shell page={page} key={page}>
      {isAdmin && !authorized ? <Account staff /> : accountPage || !error ? content
        : <section className="panel narrow">
          <h1>Não foi possível carregar a loja</h1>
          <p role="alert">{error}</p>
          <div className="row actions">
            <button className="button primary" type="button" onClick={reload}>Tentar novamente</button>
            {!isAdmin && <a className="button outline" href={href('login')}>Entrar na conta</a>}
            {signedIn && <button className="button outline" type="button" onClick={async () => {
              try {
                await signOut();
                if (!isAdmin) go('login');
              } catch (failure) { tell(failure.message); }
            }}>Sair deste dispositivo</button>}
          </div>
        </section>}
    </Shell>
  </>;
  return <>
    <Suspense fallback={fallback}>
      {isDelivery && !hasAvailability && !error && fallback}
      {isDelivery && deliveryOpen && !deliveryIntroDismissed && <LoadingScreen settings={data.settings} interactive
        onComplete={finishDeliveryPlayback} exiting={deliveryOpened} onExitComplete={dismissDeliveryIntro} />}
      {(!isDelivery || shopClosed || (hasAvailability && deliveryOpened) || (!hasAvailability && error)) && screen}
    </Suspense>
    {shopping && hasAvailability && <DeliveryCurtain closed={shopClosed} settings={data.settings} />}
  </>;
}

document.addEventListener('contextmenu', event => event.preventDefault());
console.info('🍦 Boa tentativa. Aqui você achou o console. O sorvete está no cardápio.');

createRoot(document.getElementById('root')).render(<App />);
