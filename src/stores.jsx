import React, { useState } from 'react';
import { Desktop, DownloadSimple, Headset, Plus, Storefront } from '@phosphor-icons/react';
import { cloudRequest } from './cloud-client';
import { date, money } from './store';
import { Dialog, Empty, href, useShop, useShopResource } from './ui';

const endpoint = '/api/terminals';
const status = { active: 'Autorizado', pending: 'Aguardando autorização', blocked: 'Bloqueado' };

export function Stores() {
  const { tell } = useShop();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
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
        <header><div><Desktop size={22} aria-hidden="true" /><h2>Computadores</h2></div></header>
        {!data.devices.length ? <Empty>Instale o PDV e entre com um login de operador. O computador aparecerá aqui para autorização.</Empty>
          : <ul className="stores-list">{data.devices.map(device => {
            const operator = data.operators.find(item => item.id === device.userId);
            const recent = Date.now() - Date.parse(device.seen) < 30000 && device.status === 'active' && operator?.enabled;
            return <li key={device.id}>
              <div><strong>{device.label}</strong><small>{operator?.name ?? 'Operador indisponível'} · {status[device.status]}</small>
                <small>{recent ? 'Online agora' : `Última conexão em ${date(device.seen)}`}</small>
                {device.sales.count > 0 && <small>Hoje · {device.sales.count} vendas · {money(device.sales.amount)}</small>}</div>
              <div className="row actions">
                {device.status === 'active' && <button className="button outline" onClick={() => open({ type: 'support', device })}>
                  <Headset size={18} />{device.support ? 'Atualizar suporte' : 'Suporte remoto'}</button>}
                <button className="button outline" disabled={busy} onClick={() => open({ type: 'device', device })}>
                  {device.status === 'active' ? 'Bloquear' : 'Autorizar'}</button>
              </div>
            </li>;
          })}</ul>}
      </section>
      <section className="panel stores-panel">
        <header><h2>Operadores</h2><button className="button primary" onClick={() => open({ type: 'create' })}><Plus size={19} /> Criar login</button></header>
        {!data.operators.length ? <Empty>Nenhum login criado para o PDV.</Empty> : <ul className="stores-list">{data.operators.map(operator => <li key={operator.id}>
          <div><strong>{operator.name}</strong><small>{operator.email}</small><small>{operator.enabled ? 'Acesso ativo' : 'Acesso suspenso'}</small></div>
          <div className="row actions">
            <button className="button outline" onClick={() => open({ type: 'password', operator })}>Redefinir senha</button>
            <button className="button outline" disabled={busy} onClick={() => open({ type: 'operator', operator })}>{operator.enabled ? 'Suspender acesso' : 'Reativar acesso'}</button>
          </div>
        </li>)}</ul>}
      </section>
    </>}
    {dialog && <Dialog title={{ create: 'Criar login do PDV', support: 'Suporte remoto', device: 'Acesso do computador',
      operator: 'Acesso do operador', password: 'Redefinir senha do PDV' }[dialog.type]} close={close}>
      {error && <p className="error" role="alert">{error}</p>}
      {dialog.type === 'create' && <form onSubmit={event => {
        event.preventDefault();
        void save({ action: 'create', ...Object.fromEntries(new FormData(event.currentTarget)) }, 'Login criado.');
      }}>
        <label>Nome do operador<input name="name" maxLength={100} required /></label>
        <label>E-mail<input name="email" type="email" autoComplete="off" maxLength={254} required /></label>
        <label>Senha inicial<input name="password" type="password" autoComplete="new-password" minLength={10} maxLength={72} required /></label>
        <button className="button primary" disabled={busy}>Criar login</button>
      </form>}
      {dialog.type === 'password' && <form onSubmit={event => {
        event.preventDefault();
        void save({ action: 'password', id: dialog.operator.id, password: new FormData(event.currentTarget).get('password') }, 'Senha atualizada.');
      }}>
        <label>Nova senha de {dialog.operator.name}<input name="password" type="password" autoComplete="new-password" minLength={10} maxLength={72} required /></label>
        <button className="button primary" disabled={busy}>Salvar senha</button>
      </form>}
      {dialog.type === 'support' && <form onSubmit={event => {
        event.preventDefault();
        void save({ action: 'support', id: dialog.device.id, code: new FormData(event.currentTarget).get('code') }, 'Solicitação de suporte enviada.');
      }}>
        <p>Abra a Assistência Rápida no seu Windows com <kbd>Win</kbd> + <kbd>Ctrl</kbd> + <kbd>Q</kbd>, selecione <b>Ajudar alguém</b> e informe o código gerado. A sessão começa após a autorização no computador da loja.</p>
        <label>Código de suporte<input name="code" pattern="[A-Za-z0-9]{6}" maxLength={6} autoComplete="off" required /></label>
        <button className="button primary" disabled={busy}>Enviar para {dialog.device.label}</button>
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
