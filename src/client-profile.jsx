import React, { useId, useMemo, useState } from 'react';
import { CaretDown } from '@phosphor-icons/react';
import { campaigns } from '../server/marketing.js';
import { CustomerAvatar } from './customer-avatar';
import { FiscalInvoice } from './fiscal-settings';
import { date, money, orderPayments, visibleToStore } from './store';
import { Dialog, Empty, ItemChoices, useShop } from './ui';

function ClientOrder({ order, open, toggle }) {
  const detailsId = useId();
  const paid = visibleToStore(order);
  return <li className="client-order">
    <button className="client-order-trigger" type="button" aria-label={`Pedido #${order.id}, ${order.channel}, ${order.status}`}
      aria-expanded={open} aria-controls={detailsId} onClick={toggle}>
      <span><strong>#{order.id}</strong><small>{order.channel} · {date(order.created)}</small></span>
      <span className={`badge${order.status === 'Cancelado' ? ' warn' : ''}`}>{order.status}</span>
      <strong>{money(order.total)}</strong>
      <CaretDown size={16} aria-hidden="true" />
    </button>
    <div id={detailsId} className="client-order-details" hidden={!open}>
      {open && <>
        <ul className="plain-list">{order.items.map((item, index) => <li className="row between" key={`${item.key ?? item.id}:${index}`}>
          <span>{item.qty}× {item.name}<ItemChoices choices={item.choices} /></span><b>{money(item.qty * item.price)}</b>
        </li>)}</ul>
        {order.address && <p><b>Endereço do pedido</b> · {order.address}</p>}
        {paid ? orderPayments(order).map(({ method, amount }, index) => <p key={`${method}:${index}`}>{method} · {money(amount)}</p>)
          : order.method && <p>Forma selecionada · {order.method}</p>}
        <FiscalInvoice order={order} staff />
      </>}
    </div>
  </li>;
}

export function ClientProfile({ customer, close }) {
  const { data } = useShop();
  const [selected, setSelected] = useState(null);
  const orders = useMemo(() => data.orders.filter(order => order.customerId === customer.id)
    .sort((a, b) => Date.parse(b.created) - Date.parse(a.created)), [data.orders, customer.id]);
  const account = data.partners[customer.id];
  const roles = [account?.influencer?.active && 'Influencer', account?.courier?.active && 'Entregador'].filter(Boolean);
  const fields = [
    ['ID do cliente', customer.code], ['Telefone', customer.phone], ['E-mail', customer.email, 'client-profile-email'],
    ['Comportamento', campaigns[customer.segment]?.label], ['Produto mais pedido', customer.mostOrdered],
    ['Último celular no delivery', customer.device], ['Cargos ativos', roles.join(' · ')],
    ['Endereço de entrega', customer.address, 'client-profile-address']
  ];
  const title = <span className="client-profile-title"><CustomerAvatar customer={customer} staff decorative /><span>{customer.name}</span></span>;
  return <Dialog title={title} close={close} wide className="client-profile">
    <dl className="client-profile-fields">{fields.map(([label, value, className]) => <div key={label} className={className}>
      <dt>{label}</dt><dd>{value || '—'}</dd>
    </div>)}</dl>
    <section className="client-history">
      <h3>Histórico de pedidos <small>{orders.length}</small></h3>
      {orders.length ? <ul className="client-order-list">{orders.map(order => <ClientOrder key={order.id}
        order={order} open={selected === order.id} toggle={() => setSelected(current => current === order.id ? null : order.id)} />)}</ul>
        : <Empty>Nenhum pedido vinculado a este cliente.</Empty>}
    </section>
  </Dialog>;
}
