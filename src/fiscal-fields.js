export const fiscalProductFields = [
  { name: 'codigo_ncm', label: 'NCM', pattern: '[0-9]{8}', help: 'Classificação da mercadoria com 8 dígitos.' },
  { name: 'cfop', label: 'CFOP', pattern: '5[0-9]{3}', help: 'Código da operação interna em Goiás.' },
  { name: 'icms_origem', label: 'Origem do ICMS', pattern: '[0-8]', help: 'Código de origem da mercadoria, de 0 a 8.' },
  { name: 'icms_situacao_tributaria', label: 'CST ou CSOSN do ICMS', pattern: '[0-9]{2,3}', help: 'Use o código que a contabilidade indicar para seu regime.' },
  { name: 'pis_situacao_tributaria', label: 'CST do PIS', pattern: '[0-9]{2}', help: 'Dois dígitos, conforme orientação contábil.' },
  { name: 'cofins_situacao_tributaria', label: 'CST da COFINS', pattern: '[0-9]{2}', help: 'Dois dígitos, conforme orientação contábil.' },
  { name: 'cest', label: 'CEST', pattern: '[0-9]{7}', optional: true, help: 'Sete dígitos se exigido para a mercadoria.' },
  { name: 'codigo_barras_comercial', label: 'GTIN ou EAN', pattern: '[0-9]{8}|[0-9]{12,14}', optional: true, help: 'Informe o código de barras oficial se o produto possuir GTIN.' },
  { name: 'codigo_beneficio_fiscal', label: 'Benefício fiscal (cBenef)', pattern: '[A-Z0-9]{5,10}', optional: true, help: 'Preencha se a contabilidade indicar benefício ou código específico de GO.' }
];

export const fiscalModelFields = fiscalProductFields.filter(field => field.name !== 'codigo_barras_comercial');

export function validFiscalField(field, value, regime) {
  const icmsLength = ['1', '4'].includes(regime) ? 3 : ['2', '3'].includes(regime) ? 2 : null;
  return new RegExp('^(?:' + field.pattern + ')$').test(value)
    && (field.name !== 'icms_situacao_tributaria' || !icmsLength || value.length === icmsLength);
}

export function incompleteFiscalFields(fields, regime) {
  return fiscalProductFields.filter(field => {
    const value = String(fields?.[field.name] ?? '').trim();
    return value ? !validFiscalField(field, value, regime) : !field.optional;
  });
}

export function fiscalCpf(value) {
  const digits = String(value ?? '').replace(/[.\s-]/g, '');
  if (!/^\d{11}$/.test(digits) || /^(\d)\1+$/.test(digits)) return '';
  for (let length = 9; length <= 10; length++) {
    const sum = [...digits.slice(0, length)].reduce((total, digit, index) => total + digit * (length + 1 - index), 0);
    if ((sum * 10 % 11) % 10 !== Number(digits[length])) return '';
  }
  return digits;
}

export function fiscalCnpj(value) {
  const digits = String(value ?? '').replace(/[.\/\s-]/g, '').toUpperCase();
  if (!/^[A-Z0-9]{12}\d{2}$/.test(digits) || /^(\d)\1+$/.test(digits)) return '';
  for (let length = 12; length <= 13; length++) {
    const sum = [...digits.slice(0, length)].reduce((total, char, index) => total + (char.charCodeAt(0) - 48) * ((length - 1 - index) % 8 + 2), 0);
    if ((sum % 11 < 2 ? 0 : 11 - sum % 11) !== Number(digits[length])) return '';
  }
  return digits;
}
