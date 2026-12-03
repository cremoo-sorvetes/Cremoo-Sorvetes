export const addressLimits = {
  postalCode: 9, street: 120, number: 15, complement: 80, district: 70, city: 70, state: 2, reference: 160
};

export const brazilianStates = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

export function formatPostalCode(value) {
  return value.replace(/\D/g, '').slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');
}

export function normalizeLocation(value) {
  const { latitude, longitude, accuracy } = value ?? {};
  if (![latitude, longitude, accuracy].every(Number.isFinite)
    || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || accuracy < 0) return null;
  return {
    latitude: Number(latitude.toFixed(6)),
    longitude: Number(longitude.toFixed(6)),
    accuracy: Math.ceil(accuracy)
  };
}

export function addressDraft(value) {
  const source = typeof value === 'string' ? { street: value } : value;
  const fields = Object.fromEntries(Object.keys(addressLimits).map(key => [key, typeof source?.[key] === 'string' ? source[key] : '']));
  return { ...fields, location: normalizeLocation(source?.location) };
}

export function normalizeDeliveryAddress(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const fields = addressDraft(value);
  for (const [key, limit] of Object.entries(addressLimits)) {
    fields[key] = fields[key].trim();
    if (fields[key].length > limit || /[\r\n]/.test(fields[key])) return null;
  }
  if (!(fields.street && fields.number && fields.district && fields.city)
    || !brazilianStates.includes(fields.state)
    || (fields.postalCode && !/^\d{5}-?\d{3}$/.test(fields.postalCode))
    || (value.location != null && !fields.location)) return null;
  fields.postalCode = formatPostalCode(fields.postalCode);
  return fields;
}

export function deliveryAddressText({ street, number, complement, district, city, state, postalCode, reference }) {
  return [
    `${street}, ${number}`, complement, district, `${city}/${state}`,
    postalCode && `CEP ${postalCode}`, reference && `Ref. ${reference}`
  ].filter(Boolean).join(' · ');
}
