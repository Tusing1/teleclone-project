export function safeWebUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
// Only canonical Google-hosted meeting codes get a branded action. Never pass
// through an account selector, tracking query, fragment or redirect destination.
export function googleMeetUrl(input: string): string | null {
  const match = /^https:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})\/?(?:[?#][^\s\\]*)?$/i.exec(input);
  return match ? 'https://meet.google.com/' + match[1].toLowerCase() : null;
}
export function extractMessageUrls(text: string): string[] {
  const candidates = text.match(/https?:\/\/[^\s<>]+/gi) || [];
  return [...new Set(candidates.map(value => value.replace(/[.,;:!?"')\]}]+$/, '')).filter(value => safeWebUrl(value)))];
}
export function splitMessageLinks(text: string): { text: string; url?: string }[] {
  const parts: { text: string; url?: string }[] = [];
  let cursor = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<>]+/gi)) {
    const start = match.index!;
    if (start > cursor) parts.push({ text: text.slice(cursor, start) });
    const clean = match[0].replace(/[.,;:!?"')\]}]+$/, '');
    const url = safeWebUrl(clean);
    if (url) {
      parts.push({ text: clean, url });
      if (clean.length < match[0].length) parts.push({ text: match[0].slice(clean.length) });
    } else parts.push({ text: match[0] });
    cursor = start + match[0].length;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) });
  return parts;
}
