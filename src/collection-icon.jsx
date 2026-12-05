import React from 'react';

const artwork = {
  Todos: <>
    <path d="M16 10c-3.3-4.4-9.8-4.9-12 1.3-2.4 6.6 2 13.6 12 13.6s14.4-7 12-13.6C25.8 5.1 19.3 5.6 16 10Z" fill="currentColor" fillOpacity=".12" />
    <path d="M4.8 10c3-.8 3.4 1.5 4.6 2.5 1.6 1.5 2.8-1.6 4.5-1.6 2 0 1.8 3.4 3.9 3.4 2 0 2-3.8 4.3-3.8 1.7 0 2.9 1.6 4.7.4M11.4 17.8c2.4 3.6 6.8 3.6 9.2 0M25 4.8l1.3-2.3M28.8 7.1l2.3-.8" />
  </>,
  Milkshakes: <>
    <path d="m17 11 3.3-8.2 4-1M19.4 4.8l2 1.2" />
    <path d="M7.6 12a8.4 8.4 0 0 1 16.8 0M8 15h16l-2.9 12.4a1.6 1.6 0 0 1-1.5 1.3h-7.2a1.6 1.6 0 0 1-1.5-1.3Z" fill="currentColor" fillOpacity=".12" />
    <rect x="6" y="12" width="20" height="3" rx="1.3" />
    <path d="M9.3 19c2.2-1.5 3.9-1.5 6.7 0 2.7 1.5 4.5 1.5 6.7 0" />
  </>,
  Potes: <>
    <path d="M5.4 11h21.2l-2.4 14a2 2 0 0 1-2 1.7H9.8a2 2 0 0 1-2-1.7Z" fill="currentColor" fillOpacity=".12" />
    <rect x="4" y="6.3" width="24" height="4.7" rx="1.4" />
    <path d="M10 17.5c3.2-2.6 4.1 2.1 6.6 1.2 1.3-.4 2.2-2.8 5.4-1.6" />
  </>,
  Picolés: <>
    <path d="M14 22.5V27a2 2 0 0 0 4 0v-4.5" />
    <path d="M9 19.4V9.5a7 7 0 0 1 14 0v9.9a3.1 3.1 0 0 1-3.1 3.1h-7.8A3.1 3.1 0 0 1 9 19.4Z" fill="currentColor" fillOpacity=".12" />
    <path d="M13 8.5v6.3M18.8 8.5v6.3" />
  </>,
  Sorvetes: <>
    <path d="M6.3 16a5.3 5.3 0 1 1 10.5 0M16.8 16a4.5 4.5 0 1 1 9 0M11.8 11a5.1 5.1 0 0 1 9.8.7" />
    <path d="M3.8 16h24.4c-.8 5-4.5 8.9-9.8 8.9h-4.8c-5.3 0-9-3.9-9.8-8.9Z" fill="currentColor" fillOpacity=".12" />
    <path d="M11.8 28h8.4" />
  </>,
  Açaí: <>
    <path d="m19.7 16.5 5-7.8m-.5 1c-1.4-1.3-1-3.4.5-5.2 1.4-1.6 3.2-2 4.1-1.1s.5 2.9-.8 4.4c-1.3 1.7-2.9 2.5-3.8 1.9Z" />
    <circle cx="9" cy="13.6" r="2.5" fill="currentColor" fillOpacity=".12" />
    <circle cx="14.1" cy="10.6" r="2.6" fill="currentColor" fillOpacity=".12" />
    <path d="M12.7 16.6a2.5 2.5 0 0 1 4.8-1.1M4 17.1h23.5c-.6 5-4.3 8.7-9.4 8.7h-4.7C8.3 25.8 4.6 22.1 4 17.1Z" fill="currentColor" fillOpacity=".12" />
    <path d="M12 28.5h7.5M9 21c1 1.3 2.4 2 4.1 2.3" />
  </>,
  'Adicionais pagos': <>
    <path d="M5 16h22l-2.7 8.1a3 3 0 0 1-2.8 2H10.5a3 3 0 0 1-2.8-2Z" fill="currentColor" fillOpacity=".12" />
    <path d="M8 16a5 5 0 0 1 9.4-2.3A4 4 0 0 1 25 16M11 22c2.8-1.4 3.4 1.4 5.6.7 2-.6 2.6-2 4.5-.9M22 4v5m-2.5-2.5h5M11 4l1 2m-6 3 2 1" />
  </>,
  Bebidas: <>
    <rect x="12.4" y="3" width="7.2" height="4" rx="1" />
    <path d="M12.5 7v3c0 1.5-4 2.4-4 5.2v11A2.8 2.8 0 0 0 11.3 29h9.4a2.8 2.8 0 0 0 2.8-2.8v-11c0-2.8-4-3.7-4-5.2V7" fill="currentColor" fillOpacity=".12" />
    <path d="M8.5 17h15M8.5 24h15M12 20.7c2.5-1.8 5.5 1.8 8 0" />
  </>
};

export function CollectionIcon({ name }) {
  return <svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {artwork[name]}
  </svg>;
}
