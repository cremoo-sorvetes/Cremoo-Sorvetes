import { deliveryDay } from './delivery-day.js';

const sessionKey = 'cremoo-delivery-visit';
const inactivity = 30 * 60_000;
const activityUrl = '/api/delivery-activity';
const queued = new Map();
let session;
let sending = false;
let timer;
let retryDelay = 500;
let appOpened = false;
let interactedVisit;

export function deliveryVisit() {
  if (!session) {
    try { session = JSON.parse(sessionStorage.getItem(sessionKey)); } catch {}
  }
  const now = Date.now();
  const day = deliveryDay(now);
  if (!session?.id || !Number.isFinite(session.last) || now - session.last > inactivity
    || (session.day ?? deliveryDay(session.last)) !== day) session = { id: crypto.randomUUID(), last: now, day };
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
    const response = await fetch(activityUrl, {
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
  if (stage === 'opened') appOpened = true;
  const id = deliveryVisit();
  if (queued.size >= 4 && !queued.has(id)) queued.delete(queued.keys().next().value);
  queued.set(id, { ...queued.get(id), ...(stage && { [stage]: method }) });
  if (!sending && !timer) timer = setTimeout(flush, 180);
}

export function observeDelivery() {
  const connection = crypto.randomUUID();
  let sequence = 0;
  let visibleVisit;
  let lastVisibleVisit;

  function send(id, visible) {
    const body = JSON.stringify({ id, presence: { connection, sequence: ++sequence, visible } });
    if (!visible && navigator.sendBeacon?.(activityUrl, new Blob([body], { type: 'application/json' }))) return;
    void fetch(activityUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body, keepalive: true, signal: AbortSignal.timeout(8000)
    }).catch(() => {});
  }

  function leave() {
    if (!visibleVisit) return;
    send(visibleVisit, false);
    visibleVisit = undefined;
  }

  function updatePresence() {
    if (document.visibilityState !== 'visible') return leave();
    const nextVisit = deliveryVisit();
    if (visibleVisit && nextVisit !== visibleVisit) leave();
    if (lastVisibleVisit && nextVisit !== lastVisibleVisit && appOpened) trackDelivery('opened');
    lastVisibleVisit = nextVisit;
    visibleVisit = nextVisit;
    send(visibleVisit, true);
  }

  function recordInteraction(event) {
    if (!event.isTrusted || document.visibilityState !== 'visible') return;
    const id = deliveryVisit();
    if (interactedVisit === id) return;
    interactedVisit = id;
    trackDelivery('interaction');
  }

  updatePresence();
  const heartbeat = setInterval(updatePresence, 15_000);
  document.addEventListener('visibilitychange', updatePresence);
  document.addEventListener('pointerdown', recordInteraction, { passive: true, capture: true });
  document.addEventListener('keydown', recordInteraction, true);
  window.addEventListener('pagehide', leave);
  window.addEventListener('pageshow', updatePresence);
  window.addEventListener('online', updatePresence);
  return () => {
    clearInterval(heartbeat);
    document.removeEventListener('visibilitychange', updatePresence);
    document.removeEventListener('pointerdown', recordInteraction, true);
    document.removeEventListener('keydown', recordInteraction, true);
    window.removeEventListener('pagehide', leave);
    window.removeEventListener('pageshow', updatePresence);
    window.removeEventListener('online', updatePresence);
    leave();
  };
}
