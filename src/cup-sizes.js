export const cupVolumes = [200, 300, 400, 500, 700];

export function cupVolume(size) {
  if (cupVolumes.includes(size.volumeMl)) return size.volumeMl;
  const match = typeof size.name === 'string' && size.name.trim().match(/^(?:copo\s+(?:de\s+)?)?(\d{3})\s*ml$/i);
  const volume = Number(match?.[1]);
  return cupVolumes.includes(volume) ? volume : null;
}

export function cupSizeOptions(sizes = []) {
  const matched = new Map();
  const legacy = [];
  for (const size of sizes) {
    const volume = cupVolume(size);
    if (volume && !matched.has(volume)) matched.set(volume, size);
    else legacy.push({ ...size, selected: true });
  }
  return [
    ...cupVolumes.map(volumeMl => {
      const saved = matched.get(volumeMl);
      return {
        id: saved?.id ?? `cup-${volumeMl}`, name: `${volumeMl} ml`, volumeMl,
        ...(saved && { price: saved.price, photo: saved.photo, recipe: saved.recipe }),
        selected: Boolean(saved)
      };
    }),
    ...legacy
  ];
}
