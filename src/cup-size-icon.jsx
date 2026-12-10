import React from 'react';
import { cupDesigns, cupVolumes } from './cup-sizes.js';

export function CupSizeIcon({ volume }) {
  const value = volume ?? 300;
  const cup = cupDesigns[value] ?? cupDesigns[cupVolumes.reduce((previous, current) =>
    Math.abs(current - value) < Math.abs(previous - value) ? current : previous)];
  const { top, half, base, color } = cup;
  const left = 24 - half;
  const width = half * 2;
  const face = Math.round((top + 43) / 2) + 2;
  return <svg className="cup-size-icon" width="40" height="40" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path d={`M${left} ${top}H${48 - left}L${24 + base} 40Q${24 + base - 1} 43 ${23 + base} 43H${25 - base}Q${24 - base} 43 ${24 - base} 40Z`}
      fill={color} stroke="#6d197b" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M0 0H100V18c-14 0-13 43-28 43S63 21 50 21 43 43 32 43 22 20 0 22Z"
      transform={`translate(${left + 1.25} ${top + 3}) scale(${(width - 2.5) / 100} .12)`} fill="#6a2cb3" />
    <rect x={left - 1} y={top - 2} width={width + 2} height="6" rx="3" fill="#6a2cb3" stroke="#6d197b" strokeWidth="1.5" />
    <path d={`M${left + 3} ${top + 1}h${half - 4}`} fill="none" stroke="#f7e4f4" strokeWidth="1.2" strokeLinecap="round" />
    <path d={`M19 ${face}c0-2 2-3 4-2 1.5-2 4-1.5 5 .5 2 1 2 4-.5 5-2 2-5 2-7-.5-1-.5-1.5-1.5-1.5-3`}
      fill="#e567c6" stroke="#3b0d5b" strokeWidth="1" />
    <path d={`M${Math.min(41, 50 - left)} ${Math.max(4, top - 2)}l2-3m1 5 3-1`} fill="none" stroke="#6a2cb3" strokeWidth="1.5" strokeLinecap="round" />
  </svg>;
}
