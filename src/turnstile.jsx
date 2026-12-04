import React, { useEffect, useRef, useState } from 'react';

export const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
let script;

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!script) {
    script = new Promise((resolve, reject) => {
      const element = document.createElement('script');
      element.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      element.async = true;
      const timer = setTimeout(() => fail(), 12_000);
      function fail() {
        clearTimeout(timer);
        element.remove();
        reject(new Error('Verificação indisponível.'));
      }
      element.onload = () => {
        clearTimeout(timer);
        if (window.turnstile) resolve(window.turnstile);
        else fail();
      };
      element.onerror = fail;
      document.head.append(element);
    }).catch(error => { script = undefined; throw error; });
  }
  return script;
}

export function Turnstile({ onToken, attempt }) {
  const container = useRef(null);
  const instance = useRef(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    let widget;
    let api;
    onToken('');
    setError(false);
    loadTurnstile().then(turnstile => {
      if (!active) return;
      api = turnstile;
      widget = turnstile.render(container.current, {
        sitekey: turnstileSiteKey, language: 'pt-br', theme: 'light', size: 'flexible',
        callback: token => { setError(false); onToken(token); },
        'expired-callback': () => { onToken(''); api.reset(widget); },
        'error-callback': () => { onToken(''); setError(true); }
      });
      instance.current = { api, widget };
    }).catch(() => { if (active) setError(true); });
    return () => {
      active = false;
      if (widget != null) api.remove(widget);
      instance.current = null;
    };
  }, [onToken, retry]);
  useEffect(() => {
    const current = instance.current;
    if (attempt && current) current.api.reset(current.widget);
  }, [attempt]);
  return <div>
    <div ref={container} aria-label="Verificação de segurança" />
    {error && <p role="alert">A verificação de segurança está indisponível.{' '}
      <button type="button" className="account-switch" onClick={() => setRetry(count => count + 1)}>Tentar novamente</button>
    </p>}
  </div>;
}
