export const appearanceModes = ['current', 'glass'];

export function appearanceMode(value) {
  return appearanceModes.includes(value) ? value : 'current';
}
