import React, { lazy, Suspense, useId, useLayoutEffect, useRef, useState } from 'react';
import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import { useShop } from './ui';
import { GlassCard } from './vendor/liquid-glass/glass-card';
import { GlassButton } from './vendor/liquid-glass/glass-button';

const widget = name => lazy(() => import('./glass-widgets').then(module => ({ default: module[name] })));
const GlassInput = widget('GlassInput');
const GlassSelect = widget('GlassSelect');
const GlassTabs = widget('GlassTabs');
export function useGlassWidgets() {
  return useShop()?.data.settings.appearanceMode === 'glass';
}

export function AppearanceButton({ children, as, className = '', type = 'button', ...props }) {
  const glass = useGlassWidgets();
  const Element = as === 'a' ? 'a' : 'button';
  return <GlassButton asChild enabled={glass} className="mooberry-glass-button" material="tinted" tempo="quick">
    <Element className={className} {...props} {...(as !== 'a' && { type })}>{children}</Element>
  </GlassButton>;
}

const cardTint = '#fffafd';
const cardOptics = {
  tintColor: cardTint, borderColor: '#e6d1e7', borderAlpha: 0.46, shadow: 0,
  dark: { tintColor: cardTint }
};

export function AppearancePanel({ children, className, ...props }) {
  const glass = useGlassWidgets();
  return <GlassCard as="section" enabled={glass} {...props} className={glass ? `${className} mooberry-glass-card` : className}
    tint={0.94} optics={cardOptics}>{children}</GlassCard>;
}

export function AppearanceSearch({ children, icon, value, onValueChange, label, placeholder, className = '', onSubmit, autoFocus }) {
  const glass = useGlassWidgets();
  const Element = onSubmit ? 'form' : 'div';
  const input = <input aria-label={label} value={value} onChange={event => onValueChange(event.target.value)} placeholder={placeholder} autoFocus={autoFocus} />;
  const fallback = <>{icon}{input}{children}</>;
  return <Element className={glass ? `mooberry-glass-search ${className}` : `search ${className}`} onSubmit={onSubmit}>
    {glass ? <Suspense fallback={<div className="search mooberry-search-loading">{fallback}</div>}>
      <GlassInput material="tinted" size="lg" className="mooberry-glass-input" start={icon} end={children}
        aria-label={label} value={value} onValueChange={onValueChange} placeholder={placeholder} autoFocus={autoFocus}
        clearable={!children} clearLabel="Limpar busca" shake={false} />
    </Suspense> : fallback}
  </Element>;
}

export function AppearanceSelect({ fallback, ...props }) {
  return <Suspense fallback={fallback}><GlassSelect tempo="quick" {...props} /></Suspense>;
}

function GlassTabRail(props) {
  const id = useId();
  const rail = useRef(null);
  const viewport = useRef(null);
  const [edges, setEdges] = useState({ overflow: false, before: false, after: false });

  useLayoutEffect(() => {
    const wrapper = rail.current;
    const list = viewport.current;
    const track = list.firstElementChild;
    function measure() {
      const overflow = track.offsetWidth > wrapper.clientWidth + 1;
      const before = list.scrollLeft > 1;
      const after = list.scrollLeft + list.clientWidth < list.scrollWidth - 1;
      setEdges(previous => previous.overflow === overflow && previous.before === before && previous.after === after
        ? previous : { overflow, before, after });
    }
    const resize = new ResizeObserver(measure);
    resize.observe(wrapper);
    resize.observe(list);
    resize.observe(track);
    list.addEventListener('scroll', measure, { passive: true });
    measure();
    return () => {
      resize.disconnect();
      list.removeEventListener('scroll', measure);
    };
  }, []);

  function reveal(option) {
    const list = viewport.current;
    if (!option || !list) return;
    const frame = list.getBoundingClientRect();
    const item = option.getBoundingClientRect();
    const left = item.left < frame.left + 3 ? item.left - frame.left - 4
      : item.right > frame.right - 3 ? item.right - frame.right + 4 : 0;
    if (left) list.scrollBy({ left });
  }

  useLayoutEffect(() => {
    reveal(viewport.current.querySelector('[aria-checked="true"]'));
  }, [props.value, edges.overflow]);

  function page(direction) {
    const list = viewport.current;
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    list.scrollBy({ left: direction * Math.max(72, list.clientWidth * .8), behavior: smooth ? 'smooth' : 'auto' });
  }

  return <div className="mooberry-glass-tab-rail" ref={rail}>
    {edges.overflow && <button className="mooberry-tab-arrow" type="button" aria-label="Categorias anteriores"
      aria-controls={id} aria-disabled={!edges.before} onClick={() => { if (edges.before) page(-1); }}><CaretLeft aria-hidden="true" /></button>}
    <div id={id} className="mooberry-glass-tabs-scroll" ref={viewport}
      data-scroll-before={edges.before || undefined} data-scroll-after={edges.after || undefined}
      onFocus={event => reveal(event.target.closest('[role="radio"]'))}>
      <GlassTabs className="mooberry-glass-tabs" highlightClassName="mooberry-glass-tab-highlight" size="lg"
        dragSelection={false} {...props} />
    </div>
    {edges.overflow && <button className="mooberry-tab-arrow" type="button" aria-label="Mais categorias"
      aria-controls={id} aria-disabled={!edges.after} onClick={() => { if (edges.after) page(1); }}><CaretRight aria-hidden="true" /></button>}
  </div>;
}

export function AppearanceTabs({ fallback, ...props }) {
  return <Suspense fallback={fallback}><GlassTabRail {...props} /></Suspense>;
}
