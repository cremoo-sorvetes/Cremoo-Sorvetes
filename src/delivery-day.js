const storeDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
});

export const deliveryDay = date => storeDate.format(date);

function dayBoundary(day) {
  const midnight = Date.parse(day + 'T00:00:00Z');
  let low = midnight - 86_400_000;
  let high = midnight + 86_400_000;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (deliveryDay(middle) < day) low = middle;
    else high = middle;
  }
  return new Date(high).toISOString();
}

let cachedDay;
export function deliveryDayBounds(now) {
  const day = deliveryDay(now);
  if (cachedDay?.day !== day) {
    const tomorrow = new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);
    cachedDay = { day, start: dayBoundary(day), end: dayBoundary(tomorrow) };
  }
  return cachedDay;
}
