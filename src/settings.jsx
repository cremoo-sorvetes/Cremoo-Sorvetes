import React, { useState } from 'react';
import { MercadoSettings } from './mercado-settings';
import { FiscalSettings } from './fiscal-settings';
import { IntegrationSettings } from './integration-settings';
import { MarketingSettings } from './marketing-settings';
import { AppearanceSettings } from './appearance-settings';
import { AppearanceButton, AppearancePanel } from './appearance-controls';
import { settingsSections } from './settings-sections';
import { href, useShop } from './ui';

function StoreSettings() {
  const { data, commitData, flushCloud, tell } = useShop();
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(false);
  const values = { ...data.settings, fee: data.settings.fee / 100, ...draft };
  const update = event => {
    const { name, value } = event.currentTarget;
    setDraft(previous => ({ ...previous, [name]: value }));
  };

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const settings = {
      name: fields.get('name').trim(), unit: fields.get('unit').trim(), operator: fields.get('operator').trim(),
      fee: Math.round(Number(fields.get('fee')) * 100)
    };
    if (!settings.name || !settings.unit || !settings.operator) return tell('Preencha os dados da loja e do operador.');
    if (!Number.isSafeInteger(settings.fee) || settings.fee < 0) return tell('Confira a taxa de entrega.');
    const edits = Object.fromEntries(Object.entries(settings).filter(([name]) => Object.hasOwn(draft, name)));
    setSaving(true);
    try {
      if (commitData(current => ({ ...current, settings: { ...current.settings, ...edits } }), { optimistic: false }) && await flushCloud()) {
        setDraft({});
        tell('Configurações salvas.');
      }
    } finally { setSaving(false); }
  }

  return <AppearancePanel className="panel settings" aria-labelledby="store-settings-title">
    <h2 id="store-settings-title">Dados da loja</h2>
    <form onSubmit={save}>
      <label>Nome da loja<input name="name" value={values.name} onChange={update} disabled={saving} required /></label>
      <label>Unidade<input name="unit" value={values.unit} onChange={update} disabled={saving} required /></label>
      <label>Operador do caixa<input name="operator" value={values.operator} onChange={update} disabled={saving} required /></label>
      <label>Taxa de entrega em reais<input name="fee" type="number" min="0" step="0.01" required value={values.fee} onChange={update} disabled={saving} />
        <small>Valor cobrado no delivery e repassado ao entregador vinculado quando a entrega for concluída.</small>
      </label>
      <AppearanceButton type="submit" className="button primary" disabled={saving}>Salvar dados da loja</AppearanceButton>
    </form>
  </AppearancePanel>;
}

const content = {
  settings: <StoreSettings />,
  'settings-gateways': <MercadoSettings />,
  'settings-fiscal': <FiscalSettings />,
  'settings-marketing': <div className="marketing-admin"><IntegrationSettings /><MarketingSettings /></div>,
  'settings-mode': <AppearanceSettings />
};

export default function Settings({ page }) {
  return <>
    <h1>Configurações da loja</h1>
    <nav className="settings-mobile-nav" aria-label="Seções de Configurações">
      {settingsSections.map(([route, label]) => <a key={route} className="button outline" href={href(route)}
        aria-current={page === route ? 'page' : undefined}>{label}</a>)}
    </nav>
    {content[page]}
  </>;
}
