export function deliveryVisitId(value) {
  return typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value) ? value : undefined;
}

export function deliveryVisitLocation(headers, env = process.env) {
  if (env.VERCEL !== '1') return null;
  const rawCity = headers['x-vercel-ip-city'];
  const country = headers['x-vercel-ip-country'];
  const region = headers['x-vercel-ip-country-region'];
  if (typeof rawCity !== 'string' || rawCity.length > 600 || typeof country !== 'string' || !/^[A-Z]{2}$/.test(country)) return null;
  let city;
  try { city = decodeURIComponent(rawCity).normalize('NFC').trim().replace(/ +/g, ' '); } catch { return null; }
  if (city.length > 100 || !/^\p{L}[\p{L}\p{M}\p{N} .'’()\-]*$/u.test(city)) return null;
  return { geo_city: city, geo_region: typeof region === 'string' && /^[A-Z0-9]{1,3}$/.test(region) ? region : null, geo_country: country };
}
