import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Account, Cart, Catalog, CustomerShell, History, Profile } from './customer';
import { AdminShell, Orders, Pos, Reports } from './admin';
import { Cash } from './cash';
import { Inventory, Settings, Suppliers } from './inventory';
import { DeliveryChime } from './delivery-chime';
import { DeliveryPaymentSync } from './delivery-payment.jsx';
import { Addons } from './product-options';
import { MenuAdmin } from './menu-admin';
import { ShopProvider, href, useShop } from './ui';
import { LoadingScreen } from './loading-screen';
import './app.css';
import './cremoo.css';
import './motion.css';

const customer = {
  delivery: <Catalog />, search: <Catalog searching />, history: <History />, profile: <Profile />,
  signup: <Account signup />, login: <Account />, cart: <Cart />, checkout: <Cart paying />
};
const admin = {
  finance: <Reports dashboard />, reports: <Reports />, orders: <Orders />, 'delivery-orders': <Orders initialChannel="Delivery" />, cash: <Cash />,
  pos: <Pos />, menu: <MenuAdmin />, inventory: <Inventory />, alerts: <Inventory alerts />,
  suppliers: <Suppliers />, settings: <Settings />, addons: <Addons />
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
  const { data, admin: authorized, starting, error } = useShop();
  const [opening, setOpening] = useState(true);
  const [deliveryOpened, setDeliveryOpened] = useState(false);
  const isDelivery = Object.hasOwn(customer, page);
  const finishOpening = useCallback(() => setOpening(false), []);
  const finishDelivery = useCallback(() => {
    setDeliveryOpened(true);
    finishOpening();
  }, [finishOpening]);

  useEffect(() => {
    if (starting && !isDelivery) setOpening(true);
  }, [starting, isDelivery]);

  if (isDelivery && !deliveryOpened) {
    return <LoadingScreen key="delivery-opening" settings={data.settings} interactive onComplete={finishDelivery} />;
  }
  if (starting || opening) {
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
      {error ? <section className="panel narrow"><h1>Loja temporariamente indisponível</h1><p>{error}</p></section>
          : isAdmin && !authorized ? <Account staff /> : content}
    </Shell>
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
