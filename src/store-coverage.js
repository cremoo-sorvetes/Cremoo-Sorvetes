import { brazilianStates } from './delivery-address.js';

export function deliveryCityKey(address) {
  if (typeof address?.city !== 'string' || !brazilianStates.includes(address.state)) return '';
  const city = address.city.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase();
  return city ? city + '/' + address.state : '';
}

export function deliveryCoverage(areas, address) {
  if (!areas?.length) return null;
  const key = deliveryCityKey(address);
  if (!key) return null;
  const area = areas.find(item => deliveryCityKey(item) === key);
  if (!area) return 'unserved';
  return area.open ? 'open' : 'closed';
}

export const coverageMessage = {
  unserved: 'Ainda não fazemos delivery para esta cidade.',
  closed: 'O delivery está temporariamente fechado para esta cidade.'
};
