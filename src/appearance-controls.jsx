import React, { lazy, Suspense } from 'react';
import { useShop } from './ui';

const widget = name => lazy(() => import('./glass-widgets').then(module => ({ default: module[name] })));
const GlassButton = widget('GlassButton');
const GlassCard = widget('GlassCard');
const GlassInput = widget('GlassInput');
const GlassSelect = widget('GlassSelect');
const GlassTabs = widget('GlassTabs');
export function useGlassWidgets() {
  return useShop()?.data.settings.appearanceMode === 'glass';
}

export function AppearanceButton({ children, as, className = '', type = 'button', ...props }) {
  const glass = useGlassWidgets();
  const Element = as === 'a' ? 'a' : 'button';
  const element = <Element className={className} {...props} {...(as !== 'a' && { type })}>{children}</Element>;
  if (!glass) return element;
  const glassClass = `${className} mooberry-glass-button`;
  return <Suspense fallback={element}>
    {as === 'a'
      ? <GlassButton asChild className="mooberry-glass-button" material="tinted" tempo="quick">{element}</GlassButton>
      : <GlassButton className={glassClass} material="tinted" tempo="quick" type={type} {...props}>{children}</GlassButton>}
  </Suspense>;
}

const cardTint = '#fffafd';
const cardOptics = {
  tintColor: cardTint, borderColor: '#e6d1e7', borderAlpha: 0.46, shadow: 0,
  dark: { tintColor: cardTint }
};

export function AppearancePanel({ children, className, ...props }) {
  const glass = useGlassWidgets();
  const panel = <section className={className} {...props}>{children}</section>;
  return glass ? <Suspense fallback={panel}>
    <GlassCard role="region" {...props} className={`${className} mooberry-glass-card`} tint={0.94} optics={cardOptics}>{children}</GlassCard>
  </Suspense> : panel;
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

export function AppearanceTabs({ fallback, ...props }) {
  return <Suspense fallback={fallback}>
    <div className="mooberry-glass-tabs-scroll">
      <GlassTabs className="mooberry-glass-tabs" highlightClassName="mooberry-glass-tab-highlight" size="lg" {...props} />
    </div>
  </Suspense>;
}
