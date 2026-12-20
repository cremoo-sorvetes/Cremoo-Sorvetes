import React, { useState } from 'react';

export function TerminalTokenField({ masked = false, disabled = false }) {
  const [value, setValue] = useState('');
  return <label>Token de 9 dígitos<input name="token" type={masked ? 'password' : 'text'}
    inputMode="numeric" autoComplete={masked ? 'current-password' : 'off'}
    pattern="[0-9]{9}" minLength={9} maxLength={9} value={value} disabled={disabled} required
    onChange={event => setValue(event.target.value.replace(/[^0-9]/g, '').slice(0, 9))} /></label>;
}
