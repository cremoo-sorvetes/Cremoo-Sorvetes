import React, { useState } from 'react';
import { Desktop, DownloadSimple, Headset, Plus, Storefront, Trash } from '@phosphor-icons/react';
import { cloudRequest } from './cloud-client';
import { date, money } from './store';
import { Dialog, Empty, useShop, useShopResource } from './ui';
import { TerminalTokenField } from './terminal-token-field.jsx';
import { OptionPicker } from './option-picker';
import { StoreEditor, StoreOverview, StoreStockForm } from './store-details';
import { lowStock } from './store-inventory';

const endpoint = '/api/terminals';
const status = { active: 'Autorizado', pending: 'Aguardando autorização', blocked: 'Bloqueado' };

export function Stores() {
  const { tell } = useShop();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [connecting, setConnecting] = useState('');
  const refresh = async (active = () => true) => {
    try {
      const next = await cloudRequest(endpoint);
      if (active()) { setData(next); setError(''); }
    } catch (failure) { if (active()) setError(failure.message); }
  };
  useShopResource('shop terminals', refresh, true, 10000);

  async function save(body, message) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await cloudRequest(endpoint, body);
      setDialog(null);
      tell(message);
      await refresh();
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
  const stores = data?.stores ?? [];
  const storeChoices = [{ value: '', label: 'Selecione uma loja' }, ...stores.map(store => ({ value: store.id, label: store.name }))];
  const storeNames = new Map(stores.map(store => [store.id, store.name]));
  const lowStores = stores.filter(store => store.inventory.some(lowStock));
  const linked = new Set(stores.flatMap(store => store.terminals));
  const unassigned = data?.devices.filter(device => !linked.has(device.id)) ?? [];
  function deviceRow(device) {
    const operator = data.operators.find(item => item.id === device.userId);
    const online = Date.now() - Date.parse(device.seen) < 30000 && device.status === 'active' && operator?.enabled;
    return <li key={device.id}>
      <div><strong>{device.label}</strong><small>{operator?.name ?? 'Operador indisponível'} · {status[device.status]}</small>
        <small>{online ? 'Online agora' : `Última conexão em ${date(device.seen)}`}</small>
        {device.sales?.count > 0 && <small>Hoje · {device.sales.count} vendas · {money(device.sales.amount)}</small>}</div>
      <div className="row actions">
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
    </li>;
  }
  return <div className="stores-page">
    <header className="stores-hero">
      <div><Storefront size={26} aria-hidden="true" /><h1>Lojas</h1></div>
      <div className="row actions">
        <a className="button outline" href="/downloads/MooBerry-PDV-Setup-x64.exe" download><DownloadSimple size={19} aria-hidden="true" /> Baixar PDV Windows</a>
        {data && <button className="button primary" onClick={() => open({ type: 'store' })}><Plus size={19} aria-hidden="true" /> Cadastrar loja</button>}
      </div>
    </header>
    {error && !dialog && <p className="error" role="alert">{error}</p>}
    {!data && !error && <p role="status">Carregando operação da loja…</p>}
    {data && <>
      {stores.length ? <>
        <dl className="stores-metrics">
          <div><dt>Lojas cadastradas</dt><dd>{stores.length}</dd></div>
          <div><dt>Caixas abertos</dt><dd>{stores.filter(store => store.shift).length}</dd></div>
          <div><dt>Vendas das lojas hoje</dt><dd>{money(stores.reduce((sum, store) => sum + store.sales, 0))}</dd></div>
          <div><dt>Lojas com reposição</dt><dd>{lowStores.length}</dd>{!!lowStores.length && <small>{lowStores.map(store => store.name).join(' · ')}</small>}</div>
        </dl>
        {stores.map(store => <StoreOverview key={store.id} store={store} open={open} deviceRow={deviceRow}
          devices={data.devices.filter(device => store.terminals.includes(device.id))} />)}
      </> : <Empty>Cadastre a primeira loja para vincular os computadores e definir as cidades atendidas.</Empty>}
      {(unassigned.length > 0 || !data.devices.length) && <section className="panel stores-panel">
        <header><div><Desktop size={22} aria-hidden="true" /><h2>Computadores sem loja</h2></div></header>
        {unassigned.length ? <ul className="stores-list">{unassigned.map(deviceRow)}</ul>
          : <Empty>Os computadores aparecem aqui após o primeiro login no PDV.</Empty>}
      </section>}
      <section className="panel stores-panel">
        <header><h2>Operadores</h2><button className="button primary" disabled={!stores.length}
          onClick={() => open({ type: 'create', storeId: stores.length === 1 ? stores[0].id : '' })}><Plus size={19} /> Criar login</button></header>
        {!data.operators.length ? <Empty>Nenhum login criado para o PDV.</Empty> : <ul className="stores-list">{data.operators.map(operator => <li key={operator.id}>
          <div><strong>{operator.name}</strong><small>{operator.enabled ? 'Acesso ativo' : 'Acesso suspenso'}
            {storeNames.has(operator.storeId) && ` · ${storeNames.get(operator.storeId)}`}</small>
            {!operator.hasToken && <small>Token pendente</small>}</div>
          <div className="row actions">
            <button className="button outline" disabled={busy || !stores.length}
              onClick={() => open({ type: 'operator-store', operator, storeId: operator.storeId ?? '' })}>Vincular loja</button>
            <button className="button outline" onClick={() => open({ type: 'password', operator })}>{operator.hasToken ? 'Redefinir token' : 'Definir token'}</button>
            <button className="button outline" disabled={busy} onClick={() => open({ type: 'operator', operator })}>{operator.enabled ? 'Suspender acesso' : 'Reativar acesso'}</button>
            <button className="button outline" disabled={busy} onClick={() => open({ type: 'operator-delete', operator })}>
              <Trash size={18} aria-hidden="true" /> Apagar login</button>
          </div>
        </li>)}</ul>}
      </section>
    </>}
    {dialog && <Dialog title={{ store: dialog.store ? 'Editar loja' : 'Cadastrar loja', stock: dialog.item?.name, create: 'Criar login do PDV', support: 'Área de Trabalho Remota', device: 'Acesso do computador',
      operator: 'Acesso do operador', password: 'Token do PDV', 'device-delete': 'Apagar computador', 'operator-delete': 'Apagar login', 'operator-store': 'Loja do operador' }[dialog.type]} close={close}>
      {error && <p className="error" role="alert">{error}</p>}
      {dialog.type === 'store' && <StoreEditor store={dialog.store} stores={stores} devices={data.devices} busy={busy} save={save} />}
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
