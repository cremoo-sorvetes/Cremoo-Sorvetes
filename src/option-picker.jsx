import React, { useEffect, useId, useRef, useState } from 'react';
import { CaretDown, Check } from '@phosphor-icons/react';
import { AppearanceSelect, useGlassWidgets } from './appearance-controls';

export function OptionPicker(props) {
  const glass = useGlassWidgets() && typeof HTMLElement.prototype.showPopover === 'function';
  const fallback = <ClassicOptionPicker {...props} />;
  if (!glass) return fallback;
  const { onChange, className = '', ...options } = props;
  return <AppearanceSelect {...options} className={`option-picker mooberry-glass-select ${className}`} fallback={fallback}
    onValueChange={value => { if (value !== null) onChange(value); }} />;
}

function ClassicOptionPicker({ label, value, onChange, options, extraOptions = [], extraLabel, hideLabel = false, className = '', disabled = false }) {
  const [open, setOpen] = useState(false);
  const pickerId = useId();
  const root = useRef(null);
  const trigger = useRef(null);
  const panel = useRef(null);
  const selected = useRef(null);
  const current = [...options, ...extraOptions].find(option => option.value === value);

  useEffect(() => {
    if (!open) return;
    (selected.current ?? panel.current.querySelector('button'))?.focus({ preventScroll: true });
    // A tap can blur a button before click without moving focus to another element.
    function outside(event) {
      if (!root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);

  function dismiss() {
    trigger.current?.focus({ preventScroll: true });
    setOpen(false);
  }

  function onKeyDown(event) {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const buttons = Array.from(panel.current.querySelectorAll('button'));
    if (!buttons.length) return;
    event.preventDefault();
    const currentIndex = buttons.indexOf(document.activeElement);
    const offset = event.key === 'ArrowUp' ? -1 : 1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (currentIndex + offset + buttons.length) % buttons.length;
    buttons[next].focus();
  }

  function renderOption(option) {
    const active = option.value === value;
    return <button key={option.value} type="button" disabled={disabled} ref={active ? selected : undefined} aria-pressed={active} onClick={() => {
      onChange(option.value);
      dismiss();
    }}>
      <span>{option.label}</span>{active && <Check size={17} weight="bold" aria-hidden="true" />}
    </button>;
  }

  return <div ref={root} className={`option-picker ${className}`} onKeyDown={onKeyDown}>
    <span className={hideLabel ? 'sr-only' : undefined} id={pickerId + '-label'}>{label}</span>
    <button className="option-picker-trigger" type="button" disabled={disabled} ref={trigger} aria-expanded={open}
      aria-controls={pickerId} aria-labelledby={pickerId + '-label ' + pickerId + '-value'}
      onClick={() => setOpen(previous => !previous)}>
      <span id={pickerId + '-value'}>{current?.label ?? value}</span><CaretDown size={18} aria-hidden="true" />
    </button>
    <div id={pickerId} ref={panel} className="option-picker-options" hidden={!open}>
      {options.map(renderOption)}
      {extraOptions.length > 0 && <div className="option-picker-extra" role="group" aria-label={extraLabel}>
        <small aria-hidden="true">{extraLabel}</small>
        {extraOptions.map(renderOption)}
      </div>}
    </div>
  </div>;
}
