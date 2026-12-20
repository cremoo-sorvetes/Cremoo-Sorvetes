import React, { useRef, useState } from 'react';
import { cashDate, cashMonth, cashPaymentMethods, parseCash, reconcileCash, summarizeCashMonth } from './cash-closing.js';
import { DepositBoleto } from './cash-gateway';
import { pointInProgress } from './point-methods.js';
import { cashBalance } from './pos-operations.js';
import { date, money } from './store';
import { Dialog, Empty, useShop } from './ui';

const countedFields = [['notes', 'Cédulas contadas'], ['coins', 'Moedas contadas']];
const number = value => value > 0 ? '+' + money(value) : money(value);
const variance = value => value > 0 ? 'Sobra' : value < 0 ? 'Falta' : 'Conferido';
const dayLabel = day => day.split('-').reverse().join('/');

function Comparison({ rows }) {
  return <div className="table-wrap cash-comparison"><table>
    <caption className="sr-only">Conferência por forma de pagamento</caption>
    <thead><tr>{['Forma', 'Vendas', 'Ajustes de troca', 'Esperado', 'Informado', 'Diferença'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.method}>
      <th scope="row">{row.method}</th><td>{money(row.sales)}</td><td>{number(row.exchanges)}</td>
      <td>{money(row.recorded)}</td><td>{row.reported === null ? 'Registrado na venda' : money(row.reported)}</td>
      <td>{row.reported === null ? '—' : <><strong className={row.balance < 0 ? 'cash-short' : ''}>{number(row.balance)}</strong><small>{variance(row.balance)}</small></>}</td>
    </tr>)}</tbody>
  </table></div>;
}

function CloseShift({ close, complete }) {
  const { data, commitData, operator, runTerminalOperation } = useShop();
  const [fields, setFields] = useState({});
  const [note, setNote] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const shift = data.shift;
  const { expected, withdrawn } = cashBalance(data);
  const entries = Object.fromEntries(countedFields.map(([key]) => [key, parseCash(fields[key] ?? '')]));
  const review = reconcileCash(data, entries);

  async function finish(event) {
    event.preventDefault();
    if (!review || saving) return;
    if (!reviewing) {
      setError('');
      return setReviewing(true);
    }
    const closed = new Date().toISOString();
    const record = { ...shift, ...review, closed, businessDay: cashDate(closed), note: note.trim() };
    if (operator) {
      setSaving(true);
      try { complete((await runTerminalOperation('close', { ...entries, review, note })).record); }
      catch (failure) { setError(failure.message); }
      finally { setSaving(false); }
      return;
    }
    const committed = commitData(current => {
      if (current.shift?.id !== record.id || JSON.stringify(reconcileCash(current, entries)) !== JSON.stringify(review)) return null;
      return { ...current, shift: null, shifts: [record, ...current.shifts] };
    });
    if (committed) complete(record);
    else setError('O fechamento não foi salvo. Se houve novas movimentações, revise a contagem e tente novamente.');
  }

  return <Dialog title={reviewing ? 'Revisar fechamento' : 'Conferir o caixa'} close={close} wide>
    <p className="muted">{shift.operator} · {data.settings.unit} · Aberto em {date(shift.created)}</p>
    <div className="cash-review-totals">
      <div><span>Fundo de abertura</span><b>{money(shift.opening)}</b></div>
      <div><span>Sangrias registradas</span><b>{money(withdrawn)}</b></div>
      <div><span>Dinheiro esperado</span><b>{money(expected)}</b></div>
    </div>
    <form onSubmit={finish}>
      {error && <p className="error" role="alert">{error}</p>}
      {!reviewing ? <>
        <p>Informe a contagem da gaveta. Pix, cartões e pagamentos externos vêm dos registros de venda do PDV.</p>
        <div className="form-grid">{countedFields.map(([key, label]) => <label key={key}>{label} (R$)
          <input name={key} type="text" inputMode="decimal" pattern="[0-9]{1,8}([,.][0-9]{1,2})?" placeholder="0,00" required
            value={fields[key] ?? ''} onChange={event => setFields(current => ({ ...current, [key]: event.target.value }))} />
        </label>)}</div>
        <button className="button primary">Revisar fechamento</button>
      </> : <>
        <Comparison rows={review.rows} />
        <div className="row between total"><b>Cédulas para depósito</b><strong>{money(review.deposit)}</strong></div>
        <p className="muted">O valor usa as cédulas contadas menos o fundo de abertura. Separe as cédulas do depósito após confirmar.</p>
        <label>Observação (opcional)
          <textarea maxLength={400} value={note} onChange={event => setNote(event.target.value)} />
        </label>
        <div className="row actions"><button type="button" className="button outline" onClick={() => setReviewing(false)}>Voltar à contagem</button>
          <button className="button primary" disabled={saving}>{saving ? 'Fechando…' : 'Confirmar fechamento'}</button></div>
      </>}
    </form>
  </Dialog>;
}

function CashMonth() {
  const { data, setData, tell, operator } = useShop();
  const currentMonth = cashMonth(Date.now());
  const [month, setMonth] = useState(currentMonth);
  const [confirm, setConfirm] = useState(false);
  const [scope, setScope] = useState('cash');
  const saved = data.cashMonths[month];
  const { days, totals } = saved ?? summarizeCashMonth(data.shifts, month);
  const eligible = !operator && !saved && month < currentMonth && days.length > 0;
  const values = row => scope === 'cash'
    ? { over: row.cashOver, short: row.cashShort, total: row.cashNet, accumulated: row.cashAccumulated }
    : { over: row.over, short: row.short, total: row.net, accumulated: row.accumulated };
  const total = values(totals);

  function finish() {
    setData(current => {
      if (current.cashMonths[month]) return current;
      const snapshot = { ...summarizeCashMonth(current.shifts, month), closed: new Date().toISOString(), operator: current.settings.operator };
      return { ...current, cashMonths: { ...current.cashMonths, [month]: snapshot } };
    });
    setConfirm(false);
    tell('Fechamento mensal registrado.');
  }

  return <section className="panel cash-month">
    <div className="section-heading"><div><h2>Conferência mensal</h2>
      <p className="muted">{saved ? `Fechado por ${saved.operator} em ${date(saved.closed)}` : 'Sobras e faltas acumuladas por dia.'}</p></div>
      <div className="row actions">
        <label>Mês de referência<input type="month" value={month} max={currentMonth} onChange={event => { if (event.target.value) setMonth(event.target.value); }} /></label>
        <label>Movimentação<select value={scope} onChange={event => setScope(event.target.value)}><option value="cash">Dinheiro</option><option value="all">Todas as formas</option></select></label>
      </div>
    </div>
    <div className="cash-review-totals">
      <div><span>Sobras do mês</span><b>{money(total.over)}</b></div>
      <div><span>Faltas do mês</span><b className={total.short ? 'cash-short' : ''}>{money(total.short)}</b></div>
      <div><span>Saldo de divergências</span><b>{number(total.total)}</b></div>
    </div>
    {days.length ? <div className="table-wrap cash-comparison"><table>
      <caption className="sr-only">Divergências diárias e acumuladas no mês</caption>
      <thead><tr>{['Dia', 'Turnos', 'Sobras', 'Faltas', 'Saldo do dia', 'Acumulado', 'Cédulas para depósito'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{days.map(day => {
        const amounts = values(day);
        return <tr key={day.day}><th scope="row">{dayLabel(day.day)}</th><td>{day.count}</td><td>{money(amounts.over)}</td><td>{money(amounts.short)}</td>
          <td>{number(amounts.total)}</td><td><strong>{number(amounts.accumulated)}</strong></td><td>{money(day.deposit)}</td></tr>;
      })}</tbody>
    </table></div> : <Empty>Nenhum turno fechado neste mês.</Empty>}
    {eligible && <button className="button outline" onClick={() => setConfirm(true)}>Fechar mês</button>}
    {confirm && <Dialog title="Confirmar fechamento mensal" close={() => setConfirm(false)}>
      <p>Registrar o balanço de {month.split('-').reverse().join('/')} com {totals.count} {totals.count === 1 ? 'turno fechado' : 'turnos fechados'}?</p>
      <button className="button primary" onClick={finish}>Confirmar fechamento mensal</button>
    </Dialog>}
  </section>;
}

export function CashOpeningForm({ proceed = false }) {
  const { commitData, flushCloud, tell, operator, runTerminalOperation } = useShop();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingLock = useRef(false);

  async function open(event) {
    event.preventDefault();
    if (savingLock.current) return;
    const opening = parseCash(new FormData(event.currentTarget).get('opening'));
    if (opening === null) return setError('Informe um fundo de caixa válido.');
    savingLock.current = true;
    setSaving(true);
    setError('');
    try {
      if (operator) {
        await runTerminalOperation('open', { opening });
        tell('Caixa aberto.');
        return;
      }
      const started = commitData(current => current.shift ? null : { ...current, shift: {
        id: crypto.randomUUID(), operator: current.settings.operator, opening, created: new Date().toISOString()
      } }, { optimistic: false });
      if (started && await flushCloud()) tell('Caixa aberto.');
      else setError('A abertura do caixa não foi confirmada. Confira o status ou tente novamente.');
    } catch (failure) { setError(failure.message); }
    finally {
      savingLock.current = false;
      setSaving(false);
    }
  }

  return <form onSubmit={open}>
    <label>Fundo de caixa em reais<input name="opening" type="text" inputMode="decimal"
      pattern="[0-9]{1,8}([,.][0-9]{1,2})?" defaultValue="0,00" disabled={saving} required /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <button className="button primary" disabled={saving}>
      {saving ? 'Abrindo caixa…' : proceed ? 'Abrir caixa e continuar' : 'Abrir caixa'}
    </button>
  </form>;
}

export function Cash() {
  const { data } = useShop();
  const [closing, setClosing] = useState(false);
  const [newlyClosed, setNewlyClosed] = useState(null);
  const shift = data.shift;
  const pendingPoint = Boolean(shift && data.orders.some(order => order.shiftId === shift.id && pointInProgress(order)));
  const { expected, withdrawn, payments, operations } = cashBalance(data);
  const receipt = data.shifts.find(item => item.id === newlyClosed);

  function complete(record) {
    setClosing(false);
    setNewlyClosed(record.id);
  }

  return <><h1>Caixa</h1><div className="split cash-layout">
    <section className="panel"><h2>{shift ? 'Caixa aberto' : 'Abrir caixa'}</h2>
      {shift ? <><p className="muted">{shift.operator} · Aberto em {date(shift.created)}</p>
        <div className="row between"><span>Fundo de caixa</span><b>{money(shift.opening)}</b></div>
        {cashPaymentMethods(payments).map(method => <div key={method} className="row between total"><span>{method} · vendas e trocas</span><b>{money(payments.get(method) ?? 0)}</b></div>)}
        {withdrawn > 0 && <div className="row between total"><span>Sangrias</span><b>{money(-withdrawn)}</b></div>}
        <div className="row between total"><span>Dinheiro esperado</span><strong>{money(expected)}</strong></div>
        {pendingPoint && <p className="notice">Concilie a cobrança da Point no PDV antes de fechar o caixa.</p>}
        <button className="button primary" disabled={pendingPoint} onClick={() => setClosing(true)}>Fechar caixa</button>
      </> : <CashOpeningForm />}
    </section>
    {shift ? <section className="panel"><h2>Operações do caixa aberto</h2><CashOperations operations={operations} /></section>
      : receipt && <section className="panel"><h2>Caixa fechado</h2><p>{date(receipt.closed)} · {receipt.operator}</p>
        <DepositBoleto shift={receipt} /></section>}
  </div>
    <CashMonth />
    <section className="panel cash-month"><h2>Histórico de fechamentos</h2>
      {!data.shifts.length && <Empty>Nenhum caixa fechado.</Empty>}
      {data.shifts.map(item => <details className="total" key={item.id}>
        <summary><b>{date(item.closed)} · {item.operator}</b> · Dinheiro {number(item.counted - item.expected)} ({variance(item.counted - item.expected)})</summary>
        {item.rows ? <><div className="cash-review-totals">
          <div><span>Fundo</span><b>{money(item.opening)}</b></div><div><span>Sangrias</span><b>{money(item.withdrawn)}</b></div>
          <div><span>Cédulas</span><b>{money(item.notes)}</b></div><div><span>Moedas</span><b>{money(item.coins)}</b></div>
        </div><Comparison rows={item.rows} /></> : <p>Dinheiro esperado {money(item.expected)} · Contado {money(item.counted)}</p>}
        {item.note && <p>{item.note}</p>}
        {item.id !== receipt?.id && <DepositBoleto shift={item} />}
        <CashOperations operations={data.cashOperations.filter(operation => operation.shiftId === item.id)} />
      </details>)}
    </section>
    {closing && shift && <CloseShift close={() => setClosing(false)} complete={complete} />}
  </>;
}

export function CashOperations({ operations }) {
  return <div className="cash-operations">
    {!operations.length && <Empty>Nenhuma sangria ou troca registrada.</Empty>}
    {operations.map(operation => <article className="total" key={operation.id}>
      <div className="row between">
        <strong>{operation.type === 'withdrawal' ? 'Sangria' : `Troca · Cupom #${operation.orderId}`}</strong>
        <b>{money(operation.type === 'withdrawal' ? -operation.amount : operation.amount)}</b>
      </div>
      <p>{operation.type === 'withdrawal' ? operation.reason : `${operation.original.name} → ${operation.replacement.name}`}</p>
      <small className="muted">{date(operation.created)} · {operation.operator}{operation.type === 'exchange' && (operation.amount < 0 ? ' · Troco em dinheiro' : operation.method ? ` · ${operation.method}` : ' · Sem diferença')}</small>
    </article>)}
  </div>;
}
