import React, { lazy, startTransition, Suspense, useEffect, useEffectEvent, useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ShopProvider, go, href, useShop } from './ui';
import { DeliveryCurtain } from './delivery-curtain';
import { settingsSections } from './settings-sections';
import { observeDelivery, trackDelivery } from './delivery-activity';
import { brandName } from './brand.js';
import { desktopTerminal, terminalPages } from './terminal-client.js';
import './app.css';
import './mooberry.css';
import './motion.css';
import '@fontsource-variable/geist';
import './appearance.css';

const route = (load, name) => lazy(() => load().then(module => ({ default: module[name] })));
const loadCustomer = () => import('./customer');
const loadAdmin = () => import('./admin');
const loadAdminShell = () => import('./admin-shell');
const loadReports = () => import('./admin-reports');
const loadInventory = () => import('./inventory');
const loadMenu = () => import('./menu-admin');
const Account = route(loadCustomer, 'Account');
const Cart = route(loadCustomer, 'Cart');
const Catalog = route(loadCustomer, 'Catalog');
const CustomerShell = route(loadCustomer, 'CustomerShell');
const AdminShell = route(loadAdminShell, 'AdminShell');
const DeliveryChime = route(() => import('./delivery-chime'), 'DeliveryChime');
const DeliveryPaymentSync = route(() => import('./delivery-payment.jsx'), 'DeliveryPaymentSync');
const Orders = route(loadAdmin, 'Orders');
const Reports = route(loadReports, 'Reports');
const Inventory = route(loadInventory, 'Inventory');
const customer = {
  delivery: <Catalog />, search: <Catalog searching />,
  history: React.createElement(route(loadCustomer, 'History')), profile: React.createElement(route(() => import('./profile'), 'Profile')),
  function: React.createElement(route(() => import('./courier'), 'Courier')),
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
  stores: React.createElement(route(() => import('./stores'), 'Stores')),
  ...Object.fromEntries(settingsSections.map(([page]) => [page,
    <Settings page={page} />
  ]))
};
const currentPage = () => {
  const page = location.hash.replace(/^#\/?/, '');
  return desktopTerminal && !terminalPages.includes(page) ? 'pos' : page || 'delivery';
};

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

function DeliveryOpened() {
  useEffect(() => trackDelivery('opened'), []);
  return null;
}

function ShopScreen({ page, isAdmin }) {
  const { data, deliveryOpen, admin: isAdministrator, operator, signedIn, authReady, starting, error, reload, signOut, tell, resetSession } = useShop();
  const authorized = desktopTerminal ? operator : isAdministrator;
  const webAdmin = isAdmin && !desktopTerminal;
  const isDelivery = Object.hasOwn(customer, page);
  const shopClosed = deliveryOpen === false;
  const hasAvailability = deliveryOpen !== null;
  const shopping = ['delivery', 'search', 'cart', 'checkout'].includes(page);
  const accountPage = ['login', 'signup', 'recover'].includes(page) || (isAdmin && !authorized);

  useEffect(() => {
    document.title = isAdmin ? brandName + ' · Painel da loja' : brandName + ' Sorvetes · Delivery';
  }, [isAdmin]);

  useEffect(() => {
    if (isDelivery) void loadCustomer().catch(() => {});
  }, [isDelivery]);
  useEffect(() => {
    if (isDelivery && authReady && !authorized) return observeDelivery();
  }, [isDelivery, authReady, authorized]);
  useEffect(() => {
    if (!isAdmin) return;
    if (authorized) {
      if (page === 'finance' || page === 'reports') void loadReports().catch(() => {});
      if (['pos', 'orders', 'delivery-orders'].includes(page)) void loadAdmin().catch(() => {});
    } else if (!starting) void loadCustomer().catch(() => {});
  }, [authorized, isAdmin, page, starting]);
  useEffect(() => {
    if (resetSession && page !== 'recover') go('recover');
  }, [resetSession, page]);

  const Shell = isAdmin && authorized ? AdminShell : CustomerShell;
  const content = isAdmin ? admin[page] : Object.hasOwn(customer, page) ? customer[page] : (
    <section className="panel"><h1>Página não encontrada</h1><a href={href('delivery')}>Voltar ao cardápio</a></section>
  );
  const ready = (!isAdmin || authReady) && (accountPage || !starting || webAdmin && authorized);
  const loading = <p role="status">Carregando painel…</p>;
  const screen = ready && <>
    {isDelivery && deliveryOpen && authReady && !starting && !error && !authorized && <DeliveryOpened />}
    <Suspense>{signedIn && data.orders.some(order => ['pending', 'starting'].includes(order.onlinePayment?.state)) && <DeliveryPaymentSync />}
      {isAdmin && authorized && !starting && <DeliveryChime />}</Suspense>
    <Shell page={page} key={page} loading={webAdmin && starting}>
      {isAdmin && !authorized ? <Account staff /> : webAdmin && starting ? loading
        : accountPage || !error ? (webAdmin ? <Suspense fallback={loading}>{content}</Suspense> : content)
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
  if (desktopTerminal && (!authorized || error || starting)) return <main className="terminal-entry">
    <Suspense>
      {!authReady || authorized && starting && !error ? <p role="status">Conectando ao PDV…</p>
        : authorized && error ? <section className="panel narrow">
          <h1>MooBerry PDV</h1><p role="alert">{error}</p>
          <div className="row actions">
            <button type="button" className="button primary" onClick={() => reload()}>Verificar acesso</button>
            <button type="button" className="button outline" onClick={() => signOut().catch(failure => tell(failure.message))}>Sair</button>
          </div>
        </section> : <Account staff terminal />}
    </Suspense>
  </main>;
  return <>
    <Suspense fallback={webAdmin ? <main className="admin-main">{loading}</main> : undefined}>
      {webAdmin && !ready ? <main className="admin-main">{loading}</main>
        : (!isDelivery || accountPage || hasAvailability || error) && screen}
    </Suspense>
    {shopping && hasAvailability && <DeliveryCurtain closed={shopClosed} settings={data.settings} />}
  </>;
}

document.addEventListener('contextmenu', event => event.preventDefault());
console.info('🍦 Boa tentativa. Aqui você achou o console. O sorvete está no cardápio.');

createRoot(document.getElementById('root')).render(<App />);
