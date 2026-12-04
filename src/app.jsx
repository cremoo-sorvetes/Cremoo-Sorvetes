import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Account, Cart, Catalog, CustomerShell, History, Profile } from './customer';
import { AdminShell, Orders, Pos, Reports } from './admin';
import { Cash } from './cash';
import { Inventory, Suppliers } from './inventory';
import { DeliveryChime } from './delivery-chime';
import { DeliveryPaymentSync } from './delivery-payment.jsx';
import { Addons } from './product-options';
import { MenuAdmin, PosCollections } from './menu-admin';
import { ShopProvider, go, href, useShop } from './ui';
import { LoadingScreen } from './loading-screen';
import { Clients } from './partners-ui';
import { settingsSections } from './settings-sections';
import './app.css';
import './cremoo.css';
import './motion.css';

const customer = {
  delivery: <Catalog />, search: <Catalog searching />, history: <History />, profile: <Profile />,
  signup: <Account signup />, login: <Account />, recover: <Account recovery />, cart: <Cart />, checkout: <Cart paying />
};
const Settings = lazy(() => import('./settings'));
const admin = {
  finance: <Reports dashboard />, reports: <Reports />, orders: <Orders />, 'delivery-orders': <Orders initialChannel="Delivery" />, cash: <Cash />,
  pos: <Pos />, clients: <Clients />, menu: <MenuAdmin />, inventory: <Inventory />, alerts: <Inventory alerts />,
  suppliers: <Suppliers />, addons: <Addons />, 'pos-collections': <PosCollections />,
  ...Object.fromEntries(settingsSections.map(([page]) => [page,
    <Suspense fallback={<p role="status">Carregando configurações…</p>}><Settings page={page} /></Suspense>
  ]))
};
const currentPage = () => location.hash.replace(/^#\/?/, '') || 'delivery';

function App() {
  const [page, setPage] = useState(currentPage);
  useEffect(() => {
    const update = () => {
      const renderPage = () => {
        setPage(currentPage());
        window.scrollTo({ top: 0, behavior: 'instant' });
      };
      if (document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        document.startViewTransition(() => flushSync(renderPage));
      } else {
        renderPage();
      }
    };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  const isAdmin = Object.hasOwn(admin, page);
  return <ShopProvider staff={isAdmin}><ShopScreen page={page} isAdmin={isAdmin} /></ShopProvider>;
}

function ShopScreen({ page, isAdmin }) {
  const { data, admin: authorized, signedIn, starting, error, reload, signOut, tell, resetSession } = useShop();
  const [opening, setOpening] = useState(true);
  const [deliveryOpened, setDeliveryOpened] = useState(false);
  const isDelivery = Object.hasOwn(customer, page);
  const accountPage = ['login', 'signup', 'recover'].includes(page) || (isAdmin && !authorized);
  const finishOpening = useCallback(() => setOpening(false), []);
  const finishDelivery = useCallback(() => {
    setDeliveryOpened(true);
    finishOpening();
  }, [finishOpening]);

  useEffect(() => {
    if (starting && !isDelivery) setOpening(true);
  }, [starting, isDelivery]);
  useEffect(() => {
    if (resetSession && page !== 'recover') go('recover');
  }, [resetSession, page]);

  if (isDelivery && !deliveryOpened) {
    return <LoadingScreen key="delivery-opening" settings={data.settings} interactive onComplete={finishDelivery} />;
  }
  if ((starting && !accountPage) || (opening && !isDelivery)) {
    return <LoadingScreen key="loading" settings={data.settings} staticOnly={isDelivery} onComplete={finishOpening} />;
  }
  const Shell = isAdmin && authorized ? AdminShell : CustomerShell;
  const content = isAdmin ? admin[page] : Object.hasOwn(customer, page) ? customer[page] : (
    <section className="panel"><h1>Página não encontrada</h1><a href={href('delivery')}>Voltar ao cardápio</a></section>
  );
  return <>
    <DeliveryPaymentSync />
    {isAdmin && authorized && <DeliveryChime />}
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
}

createRoot(document.getElementById('root')).render(<App />);
