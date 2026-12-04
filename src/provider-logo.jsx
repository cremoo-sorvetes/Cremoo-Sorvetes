import React from 'react';

const logos = {
  asaas: ['asaas.svg', 'Asaas'],
  stone: ['stone.png', 'Stone Connect'],
  'stone-banking': ['stone.png', 'Stone'],
  resend: ['resend.svg', 'Resend'],
  focus: ['focus-nfe.svg', 'Focus NFe']
};

export function ProviderLogo({ provider }) {
  const [file, name] = logos[provider];
  return <span className={`provider-logo provider-logo-${provider}`}>
    <img src={'/art/integrations/' + file} alt={name} />
  </span>;
}
