import { isIP } from 'node:net';

const dnsName = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function remoteHost(value, suffix = process.env.CREMOO_RDP_DNS_SUFFIX) {
  if (typeof value !== 'string' || value.length > 253) return null;
  const host = value.trim().toLowerCase();
  if (isIP(host) === 4) {
    const [first, second] = host.split('.').map(Number);
    if (first === 10 || (first === 172 && second >= 16 && second <= 31)
      || (first === 192 && second === 168) || (first === 100 && second >= 64 && second <= 127)) return host;
    return null;
  }
  const domain = suffix?.trim().toLowerCase();
  return dnsName.test(host) && dnsName.test(domain ?? '') && host.endsWith('.' + domain) ? host : null;
}

export function terminalRdpProfile(host) {
  const target = remoteHost(host);
  if (!target) return null;
  return [
    `full address:s:${target}`,
    'screen mode id:i:2',
    'authentication level:i:1',
    'enablecredsspsupport:i:1',
    'prompt for credentials:i:1',
    'redirectclipboard:i:0',
    'drivestoredirect:s:',
    'redirectprinters:i:0',
    'redirectsmartcards:i:0',
    'redirectcomports:i:0',
    'audiocapturemode:i:0',
    ''
  ].join('\r\n');
}
