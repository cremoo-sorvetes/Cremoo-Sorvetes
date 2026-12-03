import React from 'react';

const cups = {
  200: { top: 19, half: 11, base: 7, color: '#ffddd3' },
  300: { top: 16, half: 11, base: 7, color: '#fbe5bd' },
  400: { top: 13, half: 12, base: 8, color: '#ffd1cd' },
  500: { top: 10, half: 13, base: 9, color: '#f9dfa9' },
  700: { top: 6, half: 15, base: 11, color: '#f7b8b5' }
};

export function CupSizeIcon({ volume }) {
  const cup = cups[volume];
  if (!cup) return null;
  const { top, half, base, color } = cup;
  const left = 24 - half;
  const width = half * 2;
  const face = Math.round((top + 43) / 2) + 2;
  return <svg className="cup-size-icon" width="40" height="40" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path d={`M${left} ${top}H${48 - left}L${24 + base} 40Q${24 + base - 1} 43 ${23 + base} 43H${25 - base}Q${24 - base} 43 ${24 - base} 40Z`}
      fill={color} stroke="#801333" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M0 0H100V18c-14 0-13 43-28 43S63 21 50 21 43 43 32 43 22 20 0 22Z"
      transform={`translate(${left + 1.25} ${top + 3}) scale(${(width - 2.5) / 100} .12)`} fill="#c91540" />
    <rect x={left - 1} y={top - 2} width={width + 2} height="6" rx="3" fill="#c91540" stroke="#801333" strokeWidth="1.5" />
    <path d={`M${left + 3} ${top + 1}h${half - 4}`} fill="none" stroke="#ffe9dc" strokeWidth="1.2" strokeLinecap="round" />
    <path d={`M20 ${face}q4 5 8 0`} fill="none" stroke="#801333" strokeWidth="1.8" strokeLinecap="round" />
    <path d={`M${48 - left + 2} ${top - 2}l2-3m1 5 3-1`} fill="none" stroke="#c91540" strokeWidth="1.5" strokeLinecap="round" />
  </svg>;
}
