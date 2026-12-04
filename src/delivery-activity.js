const sessionKey = 'cremoo-delivery-visit';
const inactivity = 30 * 60_000;
const queued = new Map();
let session;
let sending = false;
let timer;
let retryDelay = 500;

export function deliveryVisit() {
  if (!session) {
    try { session = JSON.parse(sessionStorage.getItem(sessionKey)); } catch {}
  }
  const now = Date.now();
  if (!session?.id || now - session.last > inactivity) session = { id: crypto.randomUUID(), last: now };
  session.last = now;
  try { sessionStorage.setItem(sessionKey, JSON.stringify(session)); } catch {}
  return session.id;
}

async function flush() {
  clearTimeout(timer);
  timer = undefined;
  if (sending || !queued.size) return;
  sending = true;
  const [id, steps] = queued.entries().next().value;
  queued.delete(id);
  try {
    const response = await fetch('/api/delivery-activity', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, steps }), keepalive: true, signal: AbortSignal.timeout(8000)
    });
    if (response.status === 429 || response.status >= 500) throw new Error();
    retryDelay = 500;
  } catch {
    queued.set(id, { ...steps, ...queued.get(id) });
    retryDelay = Math.min(retryDelay * 2, 60_000);
  } finally {
    sending = false;
    if (queued.size) timer = setTimeout(flush, retryDelay);
  }
}

export function trackDelivery(stage, method = true) {
  const id = deliveryVisit();
  if (queued.size >= 4 && !queued.has(id)) queued.delete(queued.keys().next().value);
  queued.set(id, { ...queued.get(id), ...(stage && { [stage]: method }) });
  if (!sending && !timer) timer = setTimeout(flush, 180);
}

export function observeDelivery() {
  function presence() {
    if (document.visibilityState === 'visible') trackDelivery();
  }
  presence();
  const heartbeat = setInterval(presence, 45_000);
  document.addEventListener('visibilitychange', presence);
  window.addEventListener('online', presence);
  return () => {
    clearInterval(heartbeat);
    document.removeEventListener('visibilitychange', presence);
    window.removeEventListener('online', presence);
  };
}
