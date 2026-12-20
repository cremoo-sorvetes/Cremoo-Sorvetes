import { appearanceMode } from './appearance';
import { supabase } from './cloud-client';
import { validCatalogSignal } from './shop-realtime';

const root = document.documentElement;
let channel;
let pending;
let refreshQueued = false;

function apply(mode) {
  root.dataset.uiMode = appearanceMode(mode);
  if (root.dataset.uiMode === 'glass') void import('@fontsource-variable/geist').catch(() => {});
}

function refresh() {
  if (document.hidden) return;
  if (pending) {
    refreshQueued = true;
    return;
  }
  pending = (async () => {
    try {
      const response = await fetch('/api/shop?view=appearance', { signal: AbortSignal.timeout(8000) });
      if (!response.ok) return;
      const { mode, realtime } = await response.json();
      apply(mode);
      const { catalog, catalogKey } = realtime ?? {};
      if (!channel && supabase && catalog && catalogKey) {
        channel = supabase.channel(catalog).on('broadcast', { event: 'changed' }, async ({ payload }) => {
          if (payload?.scope === 'appearance' && await validCatalogSignal(catalog, catalogKey, payload)) refresh();
        }).subscribe(status => { if (status === 'SUBSCRIBED') refresh(); });
      }
    } catch { /* Leave the last known appearance in place during a connection failure. */ }
    finally {
      pending = undefined;
      if (refreshQueued) {
        refreshQueued = false;
        refresh();
      }
    }
  })();
}

apply(root.dataset.uiMode);
refresh();
window.addEventListener('focus', refresh);
window.addEventListener('online', refresh);
document.addEventListener('visibilitychange', refresh);
window.setInterval(refresh, 25000);
