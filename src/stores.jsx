import React, { useState } from 'react';
import { Desktop, DownloadSimple, Headset, Plus, Storefront } from '@phosphor-icons/react';
import { cloudRequest } from './cloud-client';
import { date, money } from './store';
import { Dialog, Empty, href, useShop, useShopResource } from './ui';
import { TerminalTokenField } from './terminal-token-field.jsx';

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
  const closings = data?.closing ?? [];
  const differences = closings.map(item => item.counted - item.expected);
  return <div className="stores-page">
    <header className="stores-hero">
      <div><Storefront size={26} aria-hidden="true" /><h1>Lojas</h1>{data?.unit && <p>{data.unit}</p>}</div>
      <a className="button outline" href="/downloads/MooBerry-PDV-Setup-x64.exe" download><DownloadSimple size={19} aria-hidden="true" /> Baixar PDV Windows</a>
    </header>
    {error && !dialog && <p className="error" role="alert">{error}</p>}
    {!data && !error && <p role="status">Carregando operação da loja…</p>}
    {data && <>
      <dl className="stores-metrics">
        <div><dt>Vendas de hoje</dt><dd>{money(data.salesTotal)}</dd><small>{data.salesCount} vendas no PDV</small></div>
        <div><dt>Caixa</dt><dd>{data.shift ? 'Aberto' : 'Fechado'}</dd><small>{data.shift ? date(data.shift.created) : closings[0] ? date(closings[0].closed) : 'Sem fechamento hoje'}</small></div>
        <div><dt>Sobras de hoje</dt><dd>{money(differences.reduce((sum, delta) => sum + Math.max(0, delta), 0))}</dd></div>
        <div><dt>Faltas de hoje</dt><dd>{money(differences.reduce((sum, delta) => sum + Math.max(0, -delta), 0))}</dd></div>
      </dl>
      <div className="row actions"><a href={href('reports')} className="button outline">Relatórios de vendas</a><a href={href('cash')} className="button outline">Aberturas e fechamentos</a></div>
      <section className="panel stores-panel">
        <header><h2>Lojas e cidades atendidas</h2><button className="button primary" onClick={() => open({ type: 'store' })}>
          <Plus size={19} aria-hidden="true" /> Cadastrar loja</button></header>
        {!data.stores?.length ? <Empty>Cadastre a loja para definir quais cidades ela atende e vincular os computadores.</Empty>
          : <ul className="stores-list">{data.stores.map(store => <li key={store.id}>
            <div><strong>{store.name}</strong>
              <small>{store.cities.map(({ city, state }) => city + '/' + state).join(' · ')}</small>
              <small>{store.terminals.length} PCs · {store.deliveryOpen ? 'Delivery aberto' : 'Delivery fechado'}
                {' · '}{store.shift ? 'Caixa aberto' : 'Caixa fechado'} · {money(store.sales)} hoje</small></div>
            <button className="button outline" onClick={() => open({ type: 'store', store })}>Editar loja</button>
          </li>)}</ul>}
      </section>
      <section className="panel stores-panel">
        <header><div><Desktop size={22} aria-hidden="true" /><h2>Computadores</h2></div></header>
        {!data.devices.length ? <Empty>Instale o PDV e entre com um login de operador. O computador aparecerá aqui para autorização.</Empty>
          : <ul className="stores-list">{data.devices.map(device => {
            const operator = data.operators.find(item => item.id === device.userId);
            const recent = Date.now() - Date.parse(device.seen) < 30000 && device.status === 'active' && operator?.enabled;
            return <li key={device.id}>
              <div><strong>{device.label}</strong><small>{data.stores?.find(store => store.terminals.includes(device.id))?.name ?? 'Sem loja vinculada'}
                {' · '}{operator?.name ?? 'Operador indisponível'} · {status[device.status]}</small>
                <small>{recent ? 'Online agora' : `Última conexão em ${date(device.seen)}`}</small>
                {device.sales.count > 0 && <small>Hoje · {device.sales.count} vendas · {money(device.sales.amount)}</small>}</div>
              <div className="row actions">
                {device.status === 'active' && <>
                  {device.remoteHost && <button className="button primary" disabled={Boolean(connecting)} onClick={() => void connectRemote(device)}>
                    <Headset size={18} aria-hidden="true" />{connecting === device.id ? 'Preparando…' : 'Conectar por RDP'}</button>}
                  <button className="button outline" onClick={() => open({ type: 'support', device })}>
                    {device.remoteHost ? 'Editar endereço remoto' : 'Configurar acesso remoto'}</button>
                </>}
                <button className="button outline" disabled={busy} onClick={() => open({ type: 'device', device })}>
                  {device.status === 'active' ? 'Bloquear' : 'Autorizar'}</button>
              </div>
            </li>;
          })}</ul>}
      </section>
      <section className="panel stores-panel">
        <header><h2>Operadores</h2><button className="button primary" onClick={() => open({ type: 'create' })}><Plus size={19} /> Criar login</button></header>
        {!data.operators.length ? <Empty>Nenhum login criado para o PDV.</Empty> : <ul className="stores-list">{data.operators.map(operator => <li key={operator.id}>
          <div><strong>{operator.name}</strong><small>{operator.enabled ? 'Acesso ativo' : 'Acesso suspenso'}</small>
            {!operator.hasToken && <small>Token pendente</small>}</div>
          <div className="row actions">
            <button className="button outline" onClick={() => open({ type: 'password', operator })}>{operator.hasToken ? 'Redefinir token' : 'Definir token'}</button>
            <button className="button outline" disabled={busy} onClick={() => open({ type: 'operator', operator })}>{operator.enabled ? 'Suspender acesso' : 'Reativar acesso'}</button>
          </div>
        </li>)}</ul>}
      </section>
    </>}
    {dialog && <Dialog title={{ store: dialog.store ? 'Editar loja' : 'Cadastrar loja', create: 'Criar login do PDV', support: 'Área de Trabalho Remota', device: 'Acesso do computador',
      operator: 'Acesso do operador', password: 'Token do PDV' }[dialog.type]} close={close}>
      {error && <p className="error" role="alert">{error}</p>}
      {dialog.type === 'store' && <form onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const cities = fields.get('cities').trim().split(/\r?\n/).filter(line => line.trim()).map(line => {
          const [city, state, extra] = line.split('/');
          return { city, state: extra === undefined ? state : '' };
        });
        void save({ action: 'store-save', id: dialog.store?.id, name: fields.get('name'),
          pointId: fields.get('point'), cities, terminals: fields.getAll('terminals') }, 'Loja atualizada.');
      }}>
        <label>Nome da loja<input name="name" defaultValue={dialog.store?.name} maxLength={80} required /></label>
        <label>Cidades atendidas<textarea name="cities" rows={4} placeholder="Aragarças/GO"
          defaultValue={dialog.store?.cities.map(({ city, state }) => city + '/' + state).join('\n')} required />
          <small>Uma cidade por linha, no formato Cidade/UF.</small>
        </label>
        <label>ID da Point da loja<input name="point" defaultValue={dialog.store?.pointId} maxLength={100} />
          <small>Preencha se a loja cobrar pela Point integrada.</small></label>
        <fieldset className="store-terminal-list"><legend>Computadores desta loja</legend>
          {!data.devices.length && <small>Os computadores aparecem após o primeiro login no PDV.</small>}
          {data.devices.filter(device => !data.stores?.some(store => store.id !== dialog.store?.id && store.terminals.includes(device.id)))
            .map(device => <label className="check" key={device.id}>
              <input type="checkbox" name="terminals" value={device.id} defaultChecked={dialog.store?.terminals.includes(device.id)} /> {device.label}
            </label>)}
        </fieldset>
        <button className="button primary" disabled={busy}>Salvar loja</button>
      </form>}
      {dialog.type === 'create' && <form onSubmit={event => {
        event.preventDefault();
        void save({ action: 'create', ...Object.fromEntries(new FormData(event.currentTarget)) }, 'Login criado.');
      }}>
        <label>Nome do operador<input name="name" maxLength={100} required /></label>
        <TerminalTokenField />
        <button className="button primary" disabled={busy}>Criar login</button>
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
    </Dialog>}
  </div>;
}
