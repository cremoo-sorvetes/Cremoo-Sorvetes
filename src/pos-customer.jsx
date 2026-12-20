import React, { useState } from 'react';
import { MagnifyingGlass, UserPlus, X } from '@phosphor-icons/react';
import { searchCustomers } from './store';
import { Dialog, Empty, useShop } from './ui';
import { AppearanceButton } from './appearance-controls';

export function PosCustomer() {
  const { data, setData } = useShop();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const customer = data.customers.find(person => person.id === data.posCustomerId);
  const matches = open ? searchCustomers(data.customers, query) : [];
  function linkCustomer(id) {
    setData(current => ({ ...current, posCustomerId: id }));
    setOpen(false);
  }

  return <section className="pos-customer" aria-label="Cliente da venda">
    <div className="row between">
      <div>
        <small>Cliente da venda</small>
        <strong>{customer?.name ?? 'Sem cliente vinculado'}</strong>
      </div>
      <AppearanceButton className="button outline" onClick={() => { setQuery(''); setOpen(true); }}>
        <UserPlus size={17} />{customer ? 'Trocar' : 'Vincular'}
      </AppearanceButton>
    </div>
    {!!data.posCustomerId && <button type="button" className="button pos-unlink" onClick={() => linkCustomer(null)}><X size={15} /> Remover vínculo</button>}

    {open && <Dialog title="Vincular cliente" close={() => setOpen(false)}>
      <label className="search">
        <MagnifyingGlass size={20} />
        <input autoFocus type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Nome ou ID de 4 dígitos" aria-label="Buscar cliente por nome ou ID" />
      </label>
      {!matches.length ? <Empty>{data.customers.length
        ? 'Nenhum cliente encontrado. Confira o nome ou cole o ID do perfil.'
        : 'Nenhum cliente cadastrado. Os cadastros do delivery aparecem aqui.'}</Empty> :
        <ul className="pos-customer-results">{matches.map(person => <li key={person.id}>
          <button type="button" className="button outline" onClick={() => linkCustomer(person.id)}>
            <span><b>{person.name}</b>{person.code && <small className="customer-id">ID {person.code}</small>}</span>
            <span>{person.id === customer?.id ? 'Vinculado' : 'Selecionar'}</span>
          </button>
        </li>)}</ul>}
    </Dialog>}
  </section>;
}
