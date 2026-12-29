import { safeWebUrl } from './messageLinks';

export const STUDYGRAM_HOSTS = ['studygram-palace.lovable.app', 'studdybuddyapp.com', 'www.studdybuddyapp.com'];

// Only known application routes are internal. Downloads and unknown paths stay links.
export function internalAppPath(value: string, origin: string): string | null {
  const safe = safeWebUrl(value);
  if (!safe) return null;
  const url = new URL(safe);
  if (url.origin !== origin && !(STUDYGRAM_HOSTS.includes(url.hostname) && !url.port)) return null;
  if (!/^\/(?:auth|install|help|privacy|profile|quiz|p|q|i)?\/?$/.test(url.pathname) && !/^\/invite\/[^/]+\/?$/.test(url.pathname)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

export function publicPreviewUrl(value: string): string | null {
  const safe = safeWebUrl(value);
  if (!safe || safe.length > 2048) return null;
  const url = new URL(safe);
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (url.protocol !== 'https:' || (url.port && url.port !== '443') || !host.includes('.') || /[:[\]]/.test(host) || /^[\d.]+$/.test(host)) return null;
  if (/(^|\.)(localhost|local|internal|test|invalid|example|onion)$/.test(host)) return null;
  if (host === 'meet.google.com' || /\/(?:reset[-_]?password|magic[-_]?link|auth\/callback|invite|confirm|unsubscribe)(?:\/|$)/i.test(url.pathname)) return null;
  for (const key of url.searchParams.keys()) {
    if (/token|secret|password|credential|signature|api.?key|^code$|^auth$|^key$|^sig$|^pwd$|^pass$|^session(_?id)?$|^jwt$|^otp$/i.test(key)) return null;
  }
  url.hash = '';
  return url.href;
}

// Exact hosts only. A shared link may still be opened by the reader when it
// is not eligible for automatic metadata fetching. Never infer trust from a suffix.
const studyHosts = new Set([
  ...STUDYGRAM_HOSTS, 'nursesrevisionuganda.com', 'www.nursesrevisionuganda.com',
  'who.int','www.who.int','iris.who.int','www.cdc.gov','www.nhs.uk',
  'pubmed.ncbi.nlm.nih.gov','pmc.ncbi.nlm.nih.gov','www.ncbi.nlm.nih.gov',
  'medlineplus.gov','en.wikipedia.org','www.khanacademy.org','openstax.org',
  'www.youtube.com','youtube.com','m.youtube.com','youtu.be',
]);
const artworkHosts = new Set(['i.ytimg.com','upload.wikimedia.org','cdn.who.int','cdn.ncbi.nlm.nih.gov']);
export function approvedPreview(value:string, picture=false):string|null {
  const safe=publicPreviewUrl(value);
  if(!safe)return null;
  const host=new URL(safe).hostname;
  return studyHosts.has(host) || (picture && artworkHosts.has(host)) ? safe : null;
}

// Reject ambiguous and special address ranges.
export function isPublicAddress(ip: string): boolean {
  if (ip.includes(':')) {
    const first = parseInt(ip.split(':')[0], 16);
    return first >= 0x2000 && first < 0x4000 && !/^2001:(?!4860:)/i.test(ip) && !/^2002:/i.test(ip);
  }
  const pieces = ip.split('.');
  if (pieces.length !== 4 || pieces.some(piece => !/^\d{1,3}$/.test(piece) || Number(piece) > 255)) return false;
  const [a, b, c] = pieces.map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
}
