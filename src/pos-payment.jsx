import React, { useState } from 'react';
import { PaymentMethodPicker } from './payment-method-picker';
import { parseCash } from './cash-closing.js';
import { externalMethods, methods, money } from './store';
import { Dialog } from './ui';
import { fiscalCpf } from './fiscal-fields';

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
  const requiresTerminal = internalCardMethods.includes(method);

  return <Dialog title="Registrar pagamento" close={close}>
    <div className="row between total"><span>Total a receber</span><strong>{money(total)}</strong></div>
    {customer && <p>Cliente da venda <strong>{customer.name}</strong></p>}
    <form onSubmit={async event => {
      event.preventDefault();
      if (saving || requiresTerminal || (mixed && !validSplit)) return;
      const document = new FormData(event.currentTarget).get('fiscalCpf');
      const cpf = fiscalCpf(document);
      if (document && !cpf) return setError('Confira o CPF para a nota fiscal.');
      setError('');
      setSaving(true);
      try {
        const payments = mixed ? [{ method: 'Dinheiro', amount: cashAmount }, { method, amount: total - cashAmount }] : undefined;
        await confirm({ method, payments, fiscalCpf: cpf });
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
      {requiresTerminal && <p className="notice" role="status">Conecte uma integração de maquininha para cobrar com {method === internalCardMethods[0] ? 'débito' : 'crédito'} pelo PDV.</p>}
      {fiscal && <label>CPF para a nota fiscal<input name="fiscalCpf" inputMode="numeric" maxLength={14} required={total >= 1000000} />
        <small>{total >= 1000000 ? 'Informe o CPF do consumidor para esta venda.' : 'Preencha se o consumidor solicitar identificação.'}</small>
      </label>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary" disabled={saving || requiresTerminal || (mixed && !validSplit)}>{saving ? 'Salvando…' : requiresTerminal ? 'Cobrar na maquininha' : 'Confirmar recebimento'}</button>
    </form>
  </Dialog>;
}
