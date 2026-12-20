import React, { useRef, useState } from 'react';
import { Check, CirclesThree, SquaresFour } from '@phosphor-icons/react';
import { appearanceMode } from './appearance';
import { cloudRequest } from './cloud-client';
import { GlassSurface } from './glass-surface';
import { useShop } from './ui';

const options = [
  { id: 'current', label: 'Atual', description: 'Superfícies sólidas e tipografia MooBerry.', Icon: SquaresFour },
  { id: 'glass', label: 'Glass', description: 'Superfícies translúcidas, reflexos suaves e fonte Geist.', Icon: CirclesThree }
];

export function AppearanceSettings() {
  const { data, reload } = useShop();
  const selected = appearanceMode(data.settings.appearanceMode);
  const [saving, setSaving] = useState('');
  const [feedback, setFeedback] = useState(null);
  const pending = useRef(false);

  async function selectMode(mode) {
    if (pending.current || mode === selected) return;
    pending.current = true;
    setSaving(mode);
    setFeedback(null);
    try {
      await cloudRequest('/api/shop', { action: 'appearance-mode', mode });
      await reload({ afterCurrent: true, background: true });
      setFeedback({ message: 'Aparência salva.' });
    } catch (error) {
      setFeedback({ message: error.message, error: true });
    } finally {
      pending.current = false;
      setSaving('');
    }
  }

  return <section className="panel appearance-settings" aria-labelledby="appearance-title">
    <h2 id="appearance-title">Mode</h2>
    <p>Escolha a aparência do painel, do PDV e da loja online. A mudança é aplicada a todos os dispositivos conectados.</p>
    <div className="appearance-options" role="group" aria-label="Aparência da plataforma">
      {options.map(({ id, label, description, Icon }) => <button key={id} type="button" className="appearance-option"
        aria-pressed={selected === id} aria-disabled={Boolean(saving)} onClick={() => void selectMode(id)}>
        <span className={`appearance-preview appearance-preview-${id}`} aria-hidden="true">
          <span className="appearance-preview-toolbar" data-glass-host={id === 'glass' ? '' : undefined}>
            {id === 'glass' && <GlassSurface />}
            <Icon size={23} /><i /><i />
          </span>
          <span className="appearance-preview-panels"><i /><i /></span>
        </span>
        <span className="appearance-option-name">{label}
          {selected === id && <Check size={19} aria-hidden="true" />}
        </span>
        <small>{description}</small>
      </button>)}
    </div>
    <p className={`appearance-feedback${feedback?.error ? ' error' : ''}`} role="status">
      {saving ? 'Salvando aparência…' : feedback?.message}
    </p>
  </section>;
}
