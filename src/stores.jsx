import React, { useState } from 'react';
import { CaretDown, Desktop, DownloadSimple, Headset, MagnifyingGlass, Plus, Storefront, Trash } from '@phosphor-icons/react';
import { cloudRequest } from './cloud-client';
import { date, money, searchText } from './store';
import { Dialog, Empty, useShop, useShopResource } from './ui';
import { TerminalTokenField } from './terminal-token-field.jsx';
import { OptionPicker } from './option-picker';
import { StoreEditor, StoreOverview, StoreStockForm } from './store-details';

const endpoint = '/api/terminals';
const status = { active: 'Autorizado', pending: 'Aguardando autorização', blocked: 'Bloqueado' };
const pageSize = 12;

function StoreDetails({ store, open, renderAccess }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  useShopResource('shop terminals', async active => {
    try {
      const next = await cloudRequest(endpoint + '?storeId=' + encodeURIComponent(store.id));
      if (active()) { setDetail(next.store); setError(''); }
    } catch (failure) { if (active()) setError(failure.message); }
  }, true, 10000);
  return <div className="store-expanded">
    {error && <p className="error" role="alert">{error}</p>}
    {detail ? <StoreOverview store={detail} open={open} access={renderAccess(detail)} />
      : !error && <p role="status">Carregando detalhes da loja…</p>}
  </div>;
}

export function Stores() {
  const { tell } = useShop();
  const [directory, setDirectory] = useState(null);
  const [storeList, setStoreList] = useState(null);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState(null);
  const [error, setError] = useState('');
  const [loadErrors, setLoadErrors] = useState({});
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [connecting, setConnecting] = useState('');
  const refresh = async (path, update, active = () => true) => {
    const report = message => setLoadErrors(previous => (previous[path] ?? '') === message
      ? previous : { ...previous, [path]: message });
    try {
      const next = await cloudRequest(path);
      if (active()) { update(next); report(''); }
    } catch (failure) { if (active()) report(failure.message); }
  };
  const refreshDirectory = active => refresh(endpoint, setDirectory, active);
  const refreshStores = active => refresh(endpoint + '?view=stores', next => setStoreList(next.stores), active);
  useShopResource('terminals', refreshDirectory, true, 30000);
  useShopResource('shop', refreshStores, true, 15000);
  const ready = Boolean(directory && storeList);
  const loadError = Object.values(loadErrors).find(Boolean);

  async function save(body, message) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await cloudRequest(endpoint, body);
      setDialog(null);
      tell(message);
      await Promise.all([refreshDirectory(), refreshStores()]);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  const close = () => { if (!busy) { setDialog(null); setError(''); } };
  const open = value => { setError(''); setDialog(value); };
  async function connectRemote(device) {
    if (connecting) return;
    setConnecting(device.id);
    setError('');
    try {
      const { profile } = await cloudRequest(endpoint, { action: 'remote-profile', id: device.id });
      const url = URL.createObjectURL(new Blob([profile], { type: 'application/octet-stream' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `MooBerry-${device.label.replace(/[^a-z0-9-]/gi, '-').slice(0, 60)}.rdp`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      tell('Abra o arquivo .rdp com a sua conta Windows de suporte.');
    } catch (failure) { setError(failure.message); }
    finally { setConnecting(''); }
  }
  const stores = storeList ?? [];
  const devices = directory?.devices ?? [];
  const operators = directory?.operators ?? [];
  const operatorById = new Map(operators.map(operator => [operator.id, operator]));
  const deviceById = new Map(devices.map(device => [device.id, device]));
  const storeChoices = [{ value: '', label: 'Selecione uma loja' }, ...stores.filter(store => store.id === dialog?.storeId
    || searchText(store.name).includes(searchText(dialog?.storeQuery ?? ''))).slice(0, 30).map(store => ({ value: store.id, label: store.name }))];
  const chosenStore = stores.find(store => store.id === dialog?.storeId);
  if (chosenStore && !storeChoices.some(option => option.value === chosenStore.id)) {
    storeChoices.push({ value: chosenStore.id, label: chosenStore.name });
  }
  const lowStores = stores.filter(store => store.lowStock > 0).length;
  const linked = new Set(stores.flatMap(store => store.terminals));
  const unassigned = devices.filter(device => !linked.has(device.id));
  const byStore = new Map();
  for (const operator of operators) {
    const group = byStore.get(operator.storeId) ?? [];
    group.push(operator);
    byStore.set(operator.storeId, group);
  }
  const unassignedOperators = byStore.get(undefined) ?? [];
  const unassignedPrimary = new Map([...unassigned].reverse().filter(device => !operatorById.get(device.userId)?.storeId)
    .map(device => [device.userId, device.id]));
  const operatorsWithoutDevice = unassignedOperators.filter(operator => !unassignedPrimary.has(operator.id));
  const terms = searchText(query).split(/\s+/).filter(Boolean);
  const matches = stores.filter(store => {
    const text = searchText([store.name, ...store.cities.map(city => `${city.city}/${city.state}`),
      ...store.terminals.map(id => deviceById.get(id)?.label), ...(byStore.get(store.id) ?? []).map(operator => operator.name)].join(' '));
    return terms.every(term => text.includes(term));
  }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));
  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * pageSize;

  function operatorActions(operator) {
    return <div className="row actions store-access-actions">
      <button className="button outline" disabled={busy || !stores.length}
        onClick={() => open({ type: 'operator-store', operator, storeId: operator.storeId ?? '' })}>Vincular loja</button>
      <button className="button outline" onClick={() => open({ type: 'password', operator })}>{operator.hasToken ? 'Redefinir token' : 'Definir token'}</button>
      <button className="button outline" disabled={busy} onClick={() => open({ type: 'operator', operator })}>{operator.enabled ? 'Suspender acesso' : 'Reativar acesso'}</button>
      <button className="button outline" disabled={busy} onClick={() => open({ type: 'operator-delete', operator })}>
        <Trash size={16} aria-hidden="true" /> Apagar login</button>
    </div>;
  }

  function operatorRow(operator) {
    return <li key={operator.id}><div><strong>{operator.name}</strong>
      <small>{operator.enabled ? 'Acesso ativo' : 'Acesso suspenso'}{!operator.hasToken && ' · Token pendente'}</small>
    </div>{operatorActions(operator)}</li>;
  }

  function deviceRow(device, managesOperator, sales) {
    const operator = operatorById.get(device.userId);
    const online = Date.now() - Date.parse(device.seen) < 30000 && device.status === 'active' && operator?.enabled;
    return <li key={device.id} className="store-device-row">
      <div className="store-device-info"><strong>{device.label}</strong>
        <small>{status[device.status]} · {online ? 'Online agora' : `Última conexão em ${date(device.seen)}`}</small>
        {sales?.count > 0 && <small>Hoje · {sales.count} vendas · {money(sales.amount)}</small>}</div>
      <div className="row actions store-access-actions">
        {device.status === 'active' && <>
          {device.remoteHost && <button className="button primary" disabled={Boolean(connecting)} onClick={() => void connectRemote(device)}>
            <Headset size={18} aria-hidden="true" />{connecting === device.id ? 'Preparando…' : 'Conectar por RDP'}</button>}
          <button className="button outline" onClick={() => open({ type: 'support', device })}>
            {device.remoteHost ? 'Editar endereço remoto' : 'Configurar acesso remoto'}</button>
        </>}
        <button className="button outline" disabled={busy} onClick={() => open({ type: 'device', device })}>
          {device.status === 'active' ? 'Bloquear' : 'Autorizar'}</button>
        {!linked.has(device.id) && <button className="button outline" disabled={busy} onClick={() => open({ type: 'device-delete', device })}>
          <Trash size={18} aria-hidden="true" /> Apagar computador</button>}
      </div>
      {operator && <div className="store-device-operator">
        <div><small>Operador {online ? 'conectado' : 'da última conexão'}</small><strong>{operator.name}</strong>
          <small>{operator.enabled ? 'Acesso ativo' : 'Acesso suspenso'}{!operator.hasToken && ' · Token pendente'}</small></div>
        {managesOperator && operatorActions(operator)}
      </div>}
    </li>;
  }
  function renderAccess(detail) {
    const machines = detail.terminals.map(id => deviceById.get(id)).filter(Boolean)
      .sort((a, b) => Date.parse(b.seen) - Date.parse(a.seen));
    const represented = new Set();
    const machineRows = machines.map(device => {
      const manages = operatorById.get(device.userId)?.storeId === detail.id && !represented.has(device.userId);
      if (manages) represented.add(device.userId);
      return deviceRow(device, manages, detail.terminalSales?.[device.id]);
    });
    const withoutMachine = (byStore.get(detail.id) ?? []).filter(operator => !represented.has(operator.id));
    return <div className="store-section">
      <header><h3><Desktop size={19} aria-hidden="true" /> Computadores e operadores</h3>
        <button className="button outline" onClick={() => open({ type: 'create', storeId: detail.id })}><Plus size={16} /> Criar login</button>
      </header>
      {machineRows.length ? <ul className="stores-list store-devices">{machineRows}</ul> : <p className="muted">Nenhum computador vinculado.</p>}
      {withoutMachine.length > 0 && <><small>Operadores sem computador nesta loja</small>
        <ul className="stores-list">{withoutMachine.map(operatorRow)}</ul></>}
    </div>;
  }
  return <div className="stores-page">
    <header className="stores-hero">
      <div><Storefront size={26} aria-hidden="true" /><h1>Lojas</h1></div>
      <div className="row actions">
        <a className="button outline" href="/downloads/MooBerry-PDV-Setup-x64.exe" download><DownloadSimple size={19} aria-hidden="true" /> Baixar PDV Windows</a>
        {ready && <button className="button primary" onClick={() => open({ type: 'store' })}><Plus size={19} aria-hidden="true" /> Cadastrar loja</button>}
      </div>
    </header>
    {(loadError || error && !dialog) && <p className="error" role="alert">{error && !dialog ? error : loadError}</p>}
    {!ready && !loadError && <p role="status">Carregando lojas…</p>}
    {ready && <>
      {stores.length ? <>
        <dl className="stores-metrics">
          <div><dt>Lojas cadastradas</dt><dd>{stores.length}</dd></div>
          <div><dt>Caixas abertos</dt><dd>{stores.filter(store => store.cashOpen).length}</dd></div>
          <div><dt>Vendas das lojas hoje</dt><dd>{money(stores.reduce((sum, store) => sum + store.sales, 0))}</dd></div>
          <div><dt>Lojas com reposição</dt><dd>{lowStores}</dd></div>
        </dl>
        <label className="search store-directory-search"><MagnifyingGlass size={20} aria-hidden="true" />
          <input type="search" aria-label="Buscar loja" placeholder="Buscar por loja, cidade, operador ou computador" value={query}
            onChange={event => { setQuery(event.target.value); setPage(1); setExpanded(null); }} />
        </label>
        {!matches.length ? <Empty>Nenhuma loja encontrada.</Empty> : <section className="store-directory" aria-label="Lojas cadastradas">
          {matches.slice(start, start + pageSize).map(store => {
            const isOpen = expanded === store.id;
            return <article key={store.id} className="panel store-directory-card">
              <button className="store-directory-toggle" type="button" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : store.id)}>
                <span className="store-directory-name">
                  <strong>{store.name}</strong><small>{store.cities.slice(0, 2).map(city => `${city.city}/${city.state}`).join(' · ')}
                    {store.cities.length > 2 && ` · +${store.cities.length - 2}`}</small>
                </span>
                <span className="store-directory-indicators">
                  <span className={store.deliveryOpen ? 'badge good' : 'badge warn'}>Delivery {store.deliveryOpen ? 'aberto' : 'fechado'}</span>
                  <span className={store.cashOpen ? 'badge good' : 'badge'}>Caixa {store.cashOpen ? 'aberto' : 'fechado'}</span>
                  {store.lowStock > 0 && <span className="badge warn">{store.lowStock} a repor</span>}
                </span>
                <span className="store-directory-sales"><strong>{money(store.sales)}</strong><small>Vendas hoje</small></span>
                <CaretDown className="store-directory-caret" size={17} aria-hidden="true" />
              </button>
              {isOpen && <StoreDetails store={store} open={open} renderAccess={renderAccess} />}
            </article>;
          })}
          <div className="store-directory-pagination" aria-label="Paginação de lojas">
            <span>{start + 1}–{Math.min(start + pageSize, matches.length)} de {matches.length} {matches.length === 1 ? 'loja' : 'lojas'}</span>
            {pageCount > 1 && <div className="row actions">
              <button className="button outline" disabled={currentPage === 1}
                onClick={() => { setExpanded(null); setPage(currentPage - 1); }}>Anterior</button>
              <span>{currentPage} / {pageCount}</span>
              <button className="button outline" disabled={currentPage === pageCount}
                onClick={() => { setExpanded(null); setPage(currentPage + 1); }}>Próxima</button>
            </div>}
          </div>
        </section>}
      </> : <Empty>Cadastre a primeira loja para vincular os computadores e definir as cidades atendidas.</Empty>}
      {(unassigned.length > 0 || operatorsWithoutDevice.length > 0) && <details className="panel store-details store-unassigned">
        <summary>Computadores e operadores sem loja <span className="badge">{unassigned.length + operatorsWithoutDevice.length}</span></summary>
        {unassigned.length > 0 && <ul className="stores-list">
          {unassigned.map(device => deviceRow(device, unassignedPrimary.get(device.userId) === device.id))}
        </ul>}
        {operatorsWithoutDevice.length > 0 && <ul className="stores-list">{operatorsWithoutDevice.map(operatorRow)}</ul>}
      </details>}
    </>}
    {dialog && <Dialog title={{ store: dialog.store ? 'Editar loja' : 'Cadastrar loja', stock: dialog.item?.name, create: 'Criar login do PDV', support: 'Área de Trabalho Remota', device: 'Acesso do computador',
      operator: 'Acesso do operador', password: 'Token do PDV', 'device-delete': 'Apagar computador', 'operator-delete': 'Apagar login', 'operator-store': 'Loja do operador' }[dialog.type]} close={close}>
      {error && <p className="error" role="alert">{error}</p>}
      {dialog.type === 'store' && <StoreEditor store={dialog.store} stores={stores} devices={devices} busy={busy} save={save} />}
      {dialog.type === 'stock' && <StoreStockForm store={dialog.store} item={dialog.item} busy={busy} save={save} />}
      {['create', 'operator-store'].includes(dialog.type) && <form onSubmit={event => {
        event.preventDefault();
        if (!dialog.storeId) return;
        void save({ action: dialog.type, id: dialog.operator?.id, storeId: dialog.storeId,
          ...Object.fromEntries(new FormData(event.currentTarget)) }, dialog.operator ? 'Loja do operador atualizada.' : 'Login criado.');
      }}>
        {dialog.operator ? <p>{dialog.operator.name}</p> : <>
          <label>Nome do operador<input name="name" maxLength={100} required /></label>
          <TerminalTokenField />
        </>}
        {stores.length > 30 && <label>Filtrar lojas<input value={dialog.storeQuery ?? ''}
          onChange={event => setDialog(current => ({ ...current, storeQuery: event.target.value }))} /></label>}
        <OptionPicker label="Loja" value={dialog.storeId} options={storeChoices}
          onChange={storeId => setDialog(current => ({ ...current, storeId }))} />
        <button className="button primary" disabled={busy || !dialog.storeId}>{dialog.operator ? 'Salvar vínculo' : 'Criar login'}</button>
      </form>}
      {dialog.type === 'password' && <form onSubmit={event => {
        event.preventDefault();
        void save({ action: 'password', id: dialog.operator.id, ...Object.fromEntries(new FormData(event.currentTarget)) }, 'Token atualizado.');
      }}>
        <label>Nome do operador<input name="name" defaultValue={dialog.operator.name} maxLength={100} required /></label>
        <TerminalTokenField />
        <button className="button primary" disabled={busy}>Salvar token</button>
      </form>}
      {dialog.type === 'support' && <form onSubmit={event => {
        event.preventDefault();
        void save({ action: 'remote-config', id: dialog.device.id, host: new FormData(event.currentTarget).get('host').trim() },
          'Acesso remoto atualizado.');
      }}>
        <p>Use o endereço de {dialog.device.label} na rede da empresa. O Windows do destino precisa estar preparado pelo TI para receber conexões RDP.</p>
        <label>IP privado ou nome corporativo<input name="host" maxLength={253}
          defaultValue={dialog.device.remoteHost ?? ''} autoComplete="off" required /></label>
        <div className="row actions">
          <button className="button primary" disabled={busy}>Salvar endereço</button>
          {dialog.device.remoteHost && <button type="button" className="button outline" disabled={busy}
            onClick={() => void save({ action: 'remote-config', id: dialog.device.id, host: '' }, 'Endereço remoto removido.')}>Remover endereço</button>}
        </div>
      </form>}
      {dialog.type === 'device' && <button className="button primary" disabled={busy} onClick={() => void save(
        { action: 'device', id: dialog.device.id, status: dialog.device.status === 'active' ? 'blocked' : 'active' }, 'Acesso do computador atualizado.'
      )}>{dialog.device.status === 'active' ? 'Bloquear' : 'Autorizar'} {dialog.device.label}</button>}
      {dialog.type === 'operator' && <button className="button primary" disabled={busy} onClick={() => void save(
        { action: 'operator', id: dialog.operator.id, enabled: !dialog.operator.enabled }, 'Acesso do operador atualizado.'
      )}>{dialog.operator.enabled ? 'Suspender' : 'Reativar'} {dialog.operator.name}</button>}
      {['device-delete', 'operator-delete'].includes(dialog.type) && <form onSubmit={event => {
        event.preventDefault();
        void save({ action: dialog.type, id: (dialog.device ?? dialog.operator).id },
          dialog.device ? 'Computador apagado.' : 'Login apagado.');
      }}>
        <p>{dialog.device
          ? <>O computador <strong>{dialog.device.label}</strong> sairá da lista e perderá o acesso ao PDV.</>
          : <>O login de <strong>{dialog.operator.name}</strong> será apagado e o token perderá a validade.</>}</p>
        <div className="row actions">
          <button type="button" className="button outline" onClick={close} disabled={busy}>Cancelar</button>
          <button type="submit" className="button primary" disabled={busy}>{busy ? 'Apagando…' : 'Confirmar exclusão'}</button>
        </div>
      </form>}
    </Dialog>}
  </div>;
}
