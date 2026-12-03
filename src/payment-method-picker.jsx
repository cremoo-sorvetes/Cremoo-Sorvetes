import React from 'react';
import { OptionPicker } from './option-picker';

export function PaymentMethodPicker({ label, method, onChange, options, externalOptions = [] }) {
  const toOptions = values => values.map(value => ({ value, label: value }));
  return <OptionPicker label={label} value={method} onChange={onChange}
    options={toOptions(options)} extraOptions={toOptions(externalOptions)} extraLabel="Pagamentos externos" />;
}
