import { addressLimits, brazilianStates, formatPostalCode } from './delivery-address.js';

const stateCodes = {
  acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE',
  'distrito federal': 'DF', 'espirito santo': 'ES', goias: 'GO', maranhao: 'MA',
  'mato grosso': 'MT', 'mato grosso do sul': 'MS', 'minas gerais': 'MG', para: 'PA',
  paraiba: 'PB', parana: 'PR', pernambuco: 'PE', piaui: 'PI', 'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN', 'rio grande do sul': 'RS', rondonia: 'RO', roraima: 'RR',
  'santa catarina': 'SC', 'sao paulo': 'SP', sergipe: 'SE', tocantins: 'TO'
};

function stateCode(state, code) {
  for (const value of [code, state]) {
    const abbreviation = value?.toUpperCase().replace(/^BR-/, '');
    if (brazilianStates.includes(abbreviation)) return abbreviation;
  }
  const name = state?.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
  return Object.hasOwn(stateCodes, name) ? stateCodes[name] : '';
}

export async function lookupDeliveryAddress({ latitude, longitude }, signal) {
  const url = new URL('https://photon.komoot.io/reverse');
  url.search = new URLSearchParams({ lat: latitude, lon: longitude, radius: '0.15', limit: '1' });
  const response = await fetch(url, {
    credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(7000)])
  });
  if (!response.ok) throw new Error('A consulta de endereço falhou.');
  const { features } = await response.json();
  const match = features?.[0]?.properties;
  if (match?.countrycode !== 'BR') return {};
  const postalCode = match.postcode?.trim() ?? '';
  const fields = {
    street: match.street || (match.type === 'street' ? match.name : ''),
    number: match.housenumber,
    district: match.district || match.locality,
    city: match.city,
    state: stateCode(match.state, match.statecode),
    postalCode: /^\d{5}-?\d{3}$/.test(postalCode) ? formatPostalCode(postalCode) : ''
  };
  return Object.fromEntries(Object.entries(fields).flatMap(([key, value]) => {
    const clean = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
    return clean && clean.length <= addressLimits[key] ? [[key, clean]] : [];
  }));
}

export function applyAddressSuggestion(previous, initial, suggestion, location) {
  const next = { ...previous, location };
  for (const [key, value] of Object.entries(suggestion)) {
    if (previous[key] === initial[key]) next[key] = value;
  }
  if (next.street !== previous.street) {
    for (const key of ['number', 'postalCode']) {
      if (!suggestion[key] && previous[key] === initial[key]) next[key] = '';
    }
  }
  return next;
}
