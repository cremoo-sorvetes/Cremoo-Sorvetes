import React, { useEffect, useRef, useState } from 'react';
import { PaymentMethodPicker } from './payment-method-picker';
import { parseCash } from './cash-closing.js';
import { externalMethods, methods, money } from './store';
import { Dialog } from './ui';
import { fiscalCpf } from './fiscal-fields';
import { pointMethods } from './point-methods.js';
import { AppearanceButton } from './appearance-controls';

const internalCardMethods = ['Cartão de débito', 'Cartão de crédito'];
const posMethods = methods.flatMap(method => method === 'Cartão' ? internalCardMethods : [method]);

export function PosPayment({ total, customer, close, confirm, fiscal }) {
  const [method, setMethod] = useState(posMethods[0]);
  const [split, setSplit] = useState(false);
  const [cashValue, setCashValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const canSplit = method !== 'Dinheiro' && total > 1;
  const mixed = canSplit && split;
  const cashAmount = parseCash(cashValue);
  const validSplit = cashAmount > 0 && cashAmount < total;
  const requiresTerminal = Object.hasOwn(pointMethods, method);
  const attempt = useRef(null);

  return <Dialog title="Registrar pagamento" close={close}>
    <div className="row between total"><span>Total a receber</span><strong>{money(total)}</strong></div>
    {customer && <p>Cliente da venda <strong>{customer.name}</strong></p>}
    <form onSubmit={async event => {
      event.preventDefault();
      if (saving || (mixed && !validSplit)) return;
      const document = new FormData(event.currentTarget).get('fiscalCpf');
      const cpf = fiscalCpf(document);
      if (document && !cpf) return setError('Confira o CPF para a nota fiscal.');
      setError('');
      setSaving(true);
      try {
        const payments = mixed ? [{ method: 'Dinheiro', amount: cashAmount }, { method, amount: total - cashAmount }] : undefined;
        const details = { method, payments, fiscalCpf: cpf };
        const signature = JSON.stringify([total, details]);
        if (attempt.current?.signature !== signature) attempt.current = { signature, id: crypto.randomUUID() };
        await confirm(details, requiresTerminal ? attempt.current.id : null);
      } catch (failure) {
        setError(failure.message);
      } finally { setSaving(false); }
    }}>
      <PaymentMethodPicker label="Forma recebida" method={method} options={posMethods} externalOptions={externalMethods} onChange={next => {
        setMethod(next);
        if (next === 'Dinheiro') { setSplit(false); setCashValue(''); }
      }} />
      {canSplit && <label className="pos-split-option">
        <input type="checkbox" checked={split} onChange={event => setSplit(event.target.checked)} /> Dividir com dinheiro
      </label>}
      {mixed && <>
        <label>Parte em dinheiro (R$)
          <input type="text" inputMode="decimal" placeholder="0,00" pattern="[0-9]{1,8}([,.][0-9]{1,2})?"
            value={cashValue} onChange={event => setCashValue(event.target.value)} required />
        </label>
        <div className="row between total" aria-live="polite">
          <span>{method}</span><strong>{validSplit ? money(total - cashAmount) : '—'}</strong>
        </div>
        {cashValue && !validSplit && <p className="error" role="alert">A parte em dinheiro deve ser maior que zero e menor que o total.</p>}
      </>}
      {requiresTerminal && <p className="notice">A cobrança será enviada à Point Smart 2. A venda só será registrada após a confirmação do Mercado Pago.</p>}
      {fiscal && <label>CPF para a nota fiscal<input name="fiscalCpf" inputMode="numeric" maxLength={14} required={total >= 1000000} />
        <small>{total >= 1000000 ? 'Informe o CPF do consumidor para esta venda.' : 'Preencha se o consumidor solicitar identificação.'}</small>
      </label>}
      {error && <p className="error" role="alert">{error}</p>}
      <AppearanceButton type="submit" className="button primary" disabled={saving || (mixed && !validSplit)}>{saving ? 'Processando…' : requiresTerminal ? 'Cobrar na Point' : 'Confirmar recebimento'}</AppearanceButton>
    </form>
  </Dialog>;
}

export function PointPaymentStatus({ order, close, request, finish }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const callbacks = useRef({ request, finish });
  callbacks.current = { request, finish };
  const id = order.pointPayment.id;

  async function verify(action, active = () => true) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const result = await callbacks.current.request(action, id);
      if (!active()) return;
      setError('');
      if (['paid', 'failed', 'cancelled', 'expired'].includes(result.payment.state)) callbacks.current.finish(result);
    } catch (failure) { if (active()) setError(failure.message); }
    finally { lock.current = false; if (active()) setBusy(false); }
  }

  useEffect(() => {
    let mounted = true;
    const poll = () => { if (!document.hidden) void verify('point-status', () => mounted); };
    const timer = window.setInterval(poll, 3500);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [id]);

  return <Dialog title={`Cobrança na Point · Pedido #${order.id}`} close={close}>
    <p>Conclua o pagamento de <strong>{money(order.pointPayment.amount)}</strong> na maquininha. A confirmação aparece aqui automaticamente.</p>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="row actions">
      <button className="button primary" type="button" disabled={busy} onClick={() => verify('point-status')}>{busy ? 'Consultando…' : 'Consultar pagamento'}</button>
      <button className="button outline" type="button" disabled={busy} onClick={() => verify('point-cancel')}>Cancelar cobrança</button>
    </div>
  </Dialog>;
}
