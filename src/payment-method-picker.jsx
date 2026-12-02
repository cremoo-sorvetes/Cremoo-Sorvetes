import React, { useEffect, useId, useRef, useState } from 'react';
import { CaretDown, Check } from '@phosphor-icons/react';

export function PaymentMethodPicker({ label, method, onChange, options, externalOptions }) {
  const [open, setOpen] = useState(false);
  const pickerId = useId();
  const trigger = useRef(null);
  const selected = useRef(null);

  useEffect(() => {
    if (open) selected.current?.focus();
  }, [open]);

  function dismiss() {
    trigger.current?.focus();
    setOpen(false);
  }

  function option(value) {
    const active = value === method;
    return <button key={value} type="button" ref={active ? selected : undefined} aria-pressed={active} onClick={() => {
      onChange(value);
      dismiss();
    }}>
      <span>{value}</span>{active && <Check size={17} weight="bold" aria-hidden="true" />}
    </button>;
  }

  return <div className="payment-method-picker" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event => {
    if (open && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }
  }}>
    <span id={pickerId + '-label'}>{label}</span>
    <button className="payment-method-trigger" type="button" ref={trigger} aria-expanded={open}
      aria-controls={pickerId} aria-labelledby={pickerId + '-label ' + pickerId + '-value'} onClick={() => setOpen(value => !value)}>
      <span id={pickerId + '-value'}>{method}</span><CaretDown size={18} aria-hidden="true" />
    </button>
    <div id={pickerId} className="payment-method-options" hidden={!open}>
      {options.map(option)}
      {externalOptions?.length > 0 && <div className="payment-method-external" role="group" aria-label="Pagamentos externos">
        <small aria-hidden="true">Pagamentos externos</small>
        {externalOptions.map(option)}
      </div>}
    </div>
  </div>;
}
