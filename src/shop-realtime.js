const publicKeyCache = new WeakMap();

export async function validCatalogSignal(topic, key, payload) {
  const { stamp, nonce, scope, signature } = payload ?? {};
  if (!globalThis.crypto?.subtle || !key || !Number.isSafeInteger(stamp) || Math.abs(Date.now() - stamp) > 60_000
    || typeof nonce !== 'string' || !/^[a-f0-9-]{36}$/.test(nonce)
    || !['shop', 'pricing', 'appearance'].includes(scope)
    || typeof signature !== 'string' || !/^[a-zA-Z0-9+/]{86}==$/.test(signature)) return false;
  try {
    if (!publicKeyCache.has(key)) publicKeyCache.set(key, crypto.subtle.importKey('jwk', key,
      { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']));
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await publicKeyCache.get(key),
      Uint8Array.from(atob(signature), character => character.charCodeAt(0)), new TextEncoder().encode(`${topic}:${stamp}:${nonce}:${scope}`));
  } catch { return false; }
}
