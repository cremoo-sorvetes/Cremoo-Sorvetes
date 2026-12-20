import { createClient } from '@supabase/supabase-js';
import { desktopTerminal } from './terminal-client.js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublicKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const supabase = supabaseUrl && supabasePublicKey ? createClient(supabaseUrl, supabasePublicKey) : null;

let pendingRefresh;

function authUnavailable() {
  return new Error('Não foi possível conectar ao serviço de login. Tente novamente.');
}

function isRejectedSession(error) {
  return error?.name === 'AuthSessionMissingError' || [400, 401, 403, 422].includes(error?.status);
}

async function refreshRejectedSession(rejected) {
  if (pendingRefresh?.token === rejected.access_token) return pendingRefresh.promise;
  const attempt = { token: rejected.access_token, promise: refresh() };
  pendingRefresh = attempt;
  try { return await attempt.promise; }
  finally { if (pendingRefresh === attempt) pendingRefresh = undefined; }

  async function refresh() {
    const { data, error } = await supabase.auth.getSession();
    if (error && !isRejectedSession(error)) throw authUnavailable();
    if (data.session?.user.id !== rejected.user.id) return null;
    if (data.session.access_token !== rejected.access_token) return data.session;
    const refreshed = await supabase.auth.refreshSession();
    if (refreshed.error && !isRejectedSession(refreshed.error)) throw authUnavailable();
    if (refreshed.data.session?.user.id === rejected.user.id) return refreshed.data.session;
    await discardRejectedSession(rejected);
    return null;
  }
}

async function discardRejectedSession(rejected) {
  const { data } = await supabase.auth.getSession();
  if (data.session?.access_token === rejected.access_token) await supabase.auth.signOut({ scope: 'local' });
}

export async function signOutFromDevice() {
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error && (await supabase.auth.getSession()).data.session) throw authUnavailable();
}

export async function cloudRequest(path, body) {
  function send(session) {
    return fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(session && { Authorization: 'Bearer ' + session.access_token }),
        ...(desktopTerminal && { 'X-MooBerry-Terminal': desktopTerminal.key }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    }).catch(() => { throw new Error('Não foi possível conectar à loja. Tente novamente.'); });
  }
  const auth = supabase && await supabase.auth.getSession();
  if (auth?.error && !isRejectedSession(auth.error)) throw authUnavailable();
  const session = auth?.data.session;
  let response = await send(session);
  if (response.status === 401 && session) {
    const refreshed = await refreshRejectedSession(session);
    if (refreshed) {
      response = await send(refreshed);
      if (response.status === 401) await discardRejectedSession(refreshed);
    } else if (path.split('?')[0] === '/api/shop' && !new URLSearchParams(path.split('?')[1]).has('view') && body === undefined) {
      response = await send(null);
    }
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null && !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error(data?.error || 'O serviço da loja está indisponível.');
  }
  return data;
}
