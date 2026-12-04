import { cloudDatabase, identity, jsonHandler, readGateway, requireStaff, writeGateway } from '../server/cloud-store.js';
import { failure } from '../server/cash-gateway.js';
import { checkResend, checkStone, resendSettings, stoneSettings } from '../server/integrations.js';

const integrations = {
  stone: { id: 'stone-connect', settings: stoneSettings, check: checkStone },
  resend: { id: 'resend', settings: resendSettings, check: checkResend }
};

function visibleSettings(config) {
  if (!config) return null;
  const { key, ...visible } = config;
  return { ...visible, hasKey: Boolean(key) };
}

export default jsonHandler(async req => {
  const db = cloudDatabase();
  requireStaff(await identity(db, req));
  const provider = req.query?.provider;
  if (typeof provider !== 'string' || !Object.hasOwn(integrations, provider)) throw failure(404, 'Integração não encontrada.');
  if (!['GET', 'POST'].includes(req.method)) throw failure(405, 'Método não permitido.');

  const integration = integrations[provider];
  const saved = await readGateway(db, 'config', integration.id);
  if (req.method === 'GET') return { config: visibleSettings(saved) };

  const next = integration.settings(req.body ?? {}, saved);
  const testId = await integration.check(next);
  const record = { ...next, checkedAt: new Date().toISOString(), ...(testId && { testId }) };
  if (provider === 'stone') await writeGateway(db, 'config', 'stone-checkout-' + record.mode, { mode: record.mode, key: record.key });
  await writeGateway(db, 'config', integration.id, record);
  return { config: visibleSettings(record) };
});
