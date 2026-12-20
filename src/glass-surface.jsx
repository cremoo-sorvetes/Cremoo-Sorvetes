import React, { lazy, Suspense, useSyncExternalStore } from 'react';

const GlassLayer = lazy(() => import('./vendor/liquid-glass/glass-layer'));
const reducedTransparency = window.matchMedia('(prefers-reduced-transparency: reduce)');

function subscribe(callback) {
  reducedTransparency.addEventListener('change', callback);
  return () => reducedTransparency.removeEventListener('change', callback);
}

const optics = { light: 0.22, borderColor: '#f6e6e0', borderAlpha: 0.33 };

export function GlassSurface() {
  const reduce = useSyncExternalStore(subscribe, () => reducedTransparency.matches);
  return reduce ? null : <Suspense fallback={null}>
    <GlassLayer material="tinted" optics={optics} swell={false} pull={false} />
  </Suspense>;
}
