import { createClient } from '@supabase/supabase-js';

const env = import.meta.env;
export const cloudEnabled = env.VITE_CREMOO_MODE === 'cloud'
  || (env.PROD && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname));
export const supabase = cloudEnabled && env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY
  ? createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY) : null;

export async function cloudRequest(path, body) {
  const session = supabase && (await supabase.auth.getSession()).data.session;
  const method = body === undefined ? 'GET' : 'POST';
  const response = await fetch(path, {
    method,
    headers: { ...(session && { Authorization: 'Bearer ' + session.access_token }), ...(body && { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null && !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error(data?.error || 'O serviço da loja está indisponível.');
  }
  return data;
}
