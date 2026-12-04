import React from 'react';
import { GatewaySettings } from './cash-gateway';
import { FiscalSettings } from './fiscal-settings';
import { IntegrationSettings } from './integration-settings';
import { MarketingSettings } from './marketing-settings';
import { settingsSections } from './settings-sections';
import { href, useShop } from './ui';

function StoreSettings() {
  const { data, commitData, flushCloud, tell } = useShop();

  async function save(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const settings = {
      name: fields.get('name').trim(), unit: fields.get('unit').trim(), operator: fields.get('operator').trim(),
      fee: Math.round(Number(fields.get('fee')) * 100)
    };
    if (!settings.name || !settings.unit || !settings.operator) return tell('Preencha os dados da loja e do operador.');
    if (!Number.isSafeInteger(settings.fee) || settings.fee < 0) return tell('Confira a taxa de entrega.');
    if (commitData(current => ({ ...current, settings: { ...current.settings, ...settings } })) && await flushCloud()) {
      tell('Configurações salvas.');
    }
  }

  return <section className="panel settings" aria-labelledby="store-settings-title">
    <h2 id="store-settings-title">Dados da loja</h2>
    <form onSubmit={save}>
      <label>Nome da loja<input name="name" defaultValue={data.settings.name} required /></label>
      <label>Unidade<input name="unit" defaultValue={data.settings.unit} required /></label>
      <label>Operador do caixa<input name="operator" defaultValue={data.settings.operator} required /></label>
      <label>Taxa de entrega em reais<input name="fee" type="number" min="0" step="0.01" required defaultValue={data.settings.fee / 100} />
        <small>Valor cobrado no delivery e repassado ao entregador vinculado quando a entrega for concluída.</small>
      </label>
      <button className="button primary">Salvar dados da loja</button>
    </form>
  </section>;
}

const content = {
  settings: <StoreSettings />,
  'settings-gateways': <div className="settings-gateways"><GatewaySettings /><IntegrationSettings provider="stone" /></div>,
  'settings-fiscal': <FiscalSettings />,
  'settings-marketing': <div className="marketing-admin"><IntegrationSettings provider="resend" /><MarketingSettings /></div>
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
