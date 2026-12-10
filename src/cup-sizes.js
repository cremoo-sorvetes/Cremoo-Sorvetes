export const cupDesigns = {
  50: { top: 28, half: 9, base: 6, color: '#f6e0f3' },
  100: { top: 25, half: 10, base: 6, color: '#efc9ea' },
  150: { top: 22, half: 10, base: 7, color: '#f2d1ed' },
  200: { top: 19, half: 11, base: 7, color: '#f5ddf2' },
  230: { top: 18, half: 10.5, base: 7.5, color: '#eecee4' },
  300: { top: 16, half: 11, base: 7, color: '#efc9ea' },
  350: { top: 14.5, half: 11.5, base: 7.5, color: '#f1cdec' },
  400: { top: 13, half: 12, base: 8, color: '#f4d8f0' },
  500: { top: 10, half: 13, base: 9, color: '#eab8e3' },
  550: { top: 9, half: 14, base: 9.5, color: '#eec6e9' },
  700: { top: 6, half: 15, base: 11, color: '#ebc1e5' },
  770: { top: 5, half: 16, base: 11.5, color: '#e9bfdc' },
  1000: { top: 4, half: 17, base: 12, color: '#e9b4e2' }
};

export const cupVolumes = Object.keys(cupDesigns).map(Number);
const cupLabel = volume => volume === 1000 ? '1 L' : `${volume} ml`;

export function cupVolume(size) {
  const storedVolume = Number(size?.volumeMl);
  if (Number.isSafeInteger(storedVolume) && storedVolume > 0) return storedVolume;
  const match = typeof size?.name === 'string' && size.name.trim().match(/^(?:copo\s+(?:de\s+)?)?(\d+(?:[.,]\d{1,3})?)\s*(ml|l)$/i);
  if (!match) return null;
  const number = Number(match[1].replace(',', '.'));
  const volume = match[2].toLowerCase() === 'l' ? Math.round(number * 1000) : number;
  return Number.isSafeInteger(volume) && volume > 0 ? volume : null;
}

export function cupSizeOptions(sizes = []) {
  const matched = new Map();
  const legacy = [];
  for (const size of sizes) {
    const volume = cupVolume(size);
    if (cupVolumes.includes(volume) && !matched.has(volume)) matched.set(volume, size);
    else legacy.push({ ...size, selected: true });
  }
  return [
    ...cupVolumes.map(volumeMl => {
      const saved = matched.get(volumeMl);
      return {
        id: `cup-${volumeMl}`, name: cupLabel(volumeMl), ...saved, volumeMl,
        selected: Boolean(saved)
      };
    }),
    ...legacy
  ];
}
