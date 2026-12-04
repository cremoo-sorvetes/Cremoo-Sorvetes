export const marketingFields = {
  ageRange: { label: 'Faixa etária', choices: { '18-24': '18 a 24', '25-34': '25 a 34', '35-44': '35 a 44', '45-59': '45 a 59', '60+': '60 ou mais' } },
  gender: { label: 'Gênero', choices: { woman: 'Mulher', man: 'Homem', nonbinary: 'Não binário', other: 'Outro' } },
  relationship: { label: 'Estado de relacionamento', choices: { single: 'Solteiro(a)', dating: 'Namorando', married: 'Casado(a) ou em união estável', other: 'Outro' } }
};

export function marketingPreferences(value) {
  const subscribed = value?.subscribed === true && value?.adult === true;
  if (!subscribed) return { subscribed: false };
  const profile = Object.fromEntries(Object.entries(marketingFields).flatMap(([key, { choices }]) =>
    typeof value[key] === 'string' && Object.hasOwn(choices, value[key]) ? [[key, value[key]]] : []));
  return { subscribed: true, adult: true, ...profile };
}
