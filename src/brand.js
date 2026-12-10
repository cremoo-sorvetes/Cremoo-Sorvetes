export const brandName = 'MooBerry';
export const brandLogo = '/art/mooberry/logo.png';

export const brandText = value => typeof value === 'string' ? value.replace(/\bcremoo\b/gi, brandName) : value;
