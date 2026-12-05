export const marketingFields = {
  ageRange: { label: 'Faixa etária', choices: { '18-24': '18 a 24', '25-34': '25 a 34', '35-44': '35 a 44', '45-59': '45 a 59', '60+': '60 ou mais' } },
  gender: { label: 'Gênero', choices: { woman: 'Mulher', man: 'Homem', nonbinary: 'Não binário', other: 'Outro' } },
  relationship: { label: 'Estado de relacionamento', choices: { single: 'Solteiro(a)', dating: 'Namorando', married: 'Casado(a) ou em união estável', other: 'Outro' } }
};

export function marketingPreferences(value) {
  if (value?.subscribed !== true) return { subscribed: false };
  if (value.adult !== true) return { subscribed: true };
  const profile = Object.fromEntries(Object.entries(marketingFields).flatMap(([key, { choices }]) =>
    typeof value[key] === 'string' && Object.hasOwn(choices, value[key]) ? [[key, value[key]]] : []));
  return { subscribed: true, adult: true, ...profile };
}

export const marketingCampaignAllowed = value => value?.subscribed === true && value?.adult === true;
