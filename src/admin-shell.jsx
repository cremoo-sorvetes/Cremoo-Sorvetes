import React from 'react';
import { ArrowLeft, Bell, ChartBar, ClipboardText, Gear, IceCream, Package, ShoppingCart, Storefront, Users, Wallet } from '@phosphor-icons/react';
import { Brand, href, useShop } from './ui';
import { isPendingDelivery } from './store';
import { settingsSections } from './settings-sections';
import { desktopTerminal, terminalPages } from './terminal-client.js';
import { AppearanceButton } from './appearance-controls';
import './stores.css';

export const adminLinks = [
  ['finance', 'Visão geral', ChartBar], ['pos', 'PDV / Vendas', ShoppingCart],
  ['orders', 'Pedidos', ClipboardText], ['clients', 'Clientes', Users], ['cash', 'Caixa', Wallet], ['menu', 'Cardápio', IceCream],
  ['inventory', 'Estoque', Package],
  ['suppliers', 'Fornecedores', Users], ['reports', 'Relatórios', ChartBar], ['stores', 'Lojas', Storefront], ['settings', 'Configurações', Gear]
];

export function AdminShell({ page, children, loading }) {
  const { data, signOut, tell } = useShop();
  const pendingDeliveries = data.orders.filter(isPendingDelivery).length;
  const pointOfSale = page === 'pos';
  const menuSection = ['menu', 'addons', 'pos-collections'].includes(page);
  const settingsSection = settingsSections.some(([route]) => route === page);
  const financial = page === 'finance' || page === 'cash' || page === 'reports';
  return <div className={`admin-shell admin-${page}`}>
    <header className="admin-header row between">
      <Brand settings={data.settings} />
      <strong className="admin-title">{pointOfSale ? 'VENDAS • PDV' : financial ? 'Painel Financeiro & Vendas' : 'Sistema de Gestão / PDV'}</strong>
      {!loading && <div className="row header-controls">
        <span className="operator"><small>{desktopTerminal ? data.settings.unit || 'PC sem loja vinculada'
          : pointOfSale ? 'Atendente' : 'Unidade: ' + data.settings.unit}</small><b>{data.settings.operator}</b></span>
        <AppearanceButton as="a" className="button outline cash-status" href={href('cash')}>
          <span className={data.shift ? 'dot open' : 'dot'} /> Caixa {data.shift ? 'aberto' : 'fechado'}
        </AppearanceButton>
        <a className="icon outline" href={href('delivery-orders')} aria-label={`Pedidos de delivery aguardando preparo: ${pendingDeliveries}`}>
          <Bell size={20} />{pendingDeliveries > 0 && <sup aria-hidden="true">{pendingDeliveries}</sup>}
        </a>
        {desktopTerminal && pointOfSale && <button className="button outline" onClick={() => signOut().catch(error => tell(error.message))}>Sair</button>}
      </div>}
    </header>
    <aside className="sidebar">
      <nav aria-label="Gestão">{(desktopTerminal ? adminLinks.map(item => item[0] === 'orders' ? ['delivery-orders', 'Delivery', item[2]] : item)
        .filter(([key]) => terminalPages.includes(key)) : adminLinks).map(([key, label, Icon]) => <React.Fragment key={key}>
        <a href={href(key)} className={(key === 'menu' && menuSection) || (key === 'settings' && settingsSection) ? 'active-section' : undefined}
          aria-current={!['menu', 'settings'].includes(key) && (page === key || (page === 'delivery-orders' && key === 'orders')) ? 'page' : undefined}><Icon size={21} />{label}</a>
        {key === 'menu' && menuSection && <div className="admin-submenu-group" role="group" aria-label="Submenus do Cardápio">
          <a href={href('menu')} aria-current={page === 'menu' ? 'page' : undefined}>Produtos</a>
          <a href={href('addons')} aria-current={page === 'addons' ? 'page' : undefined}>Acompanhamentos</a>
          <a href={href('pos-collections')} aria-current={page === 'pos-collections' ? 'page' : undefined}>Coleções</a>
        </div>}
        {key === 'settings' && settingsSection && <div className="admin-submenu-group settings-sidebar-menu" role="group" aria-label="Submenus de Configurações">
          {settingsSections.map(([route, name]) => <a key={route} href={href(route)} aria-current={page === route ? 'page' : undefined}>{name}</a>)}
        </div>}
      </React.Fragment>)}</nav>
      {desktopTerminal ? <button type="button" className="button outline back-shop" onClick={() => signOut().catch(error => tell(error.message))}>Sair do PDV</button>
        : <a className="back-shop" href={href('delivery')}><ArrowLeft size={18} /> Loja online</a>}
    </aside>
    <div className="admin-body"><main className="admin-main page-motion" id="content">{children}</main></div>
  </div>;
}
