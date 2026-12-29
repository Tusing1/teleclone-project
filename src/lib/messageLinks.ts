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
export function splitMessageLinks(text: string): { text: string; url?: string }[] {
  const parts: { text: string; url?: string }[] = [];
  let cursor = 0;
  // Only infer a scheme at a word boundary, never in an email address or a file name.
  const pattern = /https?:\/\/[^\s<>]+|(?:^|(?<=[\s(["'“]))(?:www\.[a-z\d-]+(?:\.[a-z\d-]+)+|(?:[a-z\d-]+\.)+(?:com|org|edu|net|ac\.ug|go\.ug|co\.ug|ug|io|gov|be|app))(?=$|[\s/?#,;:!?'"”)\]}]|\.(?:\s|$))(?:[/?#][^\s<>]*)?/gi;
  for (const match of text.matchAll(pattern)) {
    const start = match.index!;
    if (start > cursor) parts.push({ text: text.slice(cursor, start) });
    let clean = match[0].replace(/[.,;:!?"'”’\]}]+$/, '');
    // Preserve balanced parentheses in e.g. Wikipedia article names.
    const opens = clean.split('(').length;
    let closes = clean.split(')').length;
    while (clean.endsWith(')') && closes-- > opens) clean = clean.slice(0, -1);
    const url = safeWebUrl(/^https?:/i.test(clean) ? clean : 'https://' + clean);
    if (url) {
      parts.push({ text: clean, url });
      if (clean.length < match[0].length) parts.push({ text: match[0].slice(clean.length) });
    } else parts.push({ text: match[0] });
    cursor = start + match[0].length;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) });
  return parts;
}

// A URL on its own line is represented by the card itself. Keep inline links
// in sentences, and keep all links beyond the first two interactive.
export function messageCards(text: string, group: boolean) {
  const parts = splitMessageLinks(text);
  const urls = [...new Set(parts.flatMap(p => p.url && !(group && googleMeetUrl(p.url)) ? [p.url] : []))].slice(0, 2);
  if (!urls.length) return { text, urls };
  const standalone = new Set(parts.filter(p => p.url && urls.includes(p.url)).map(p => p.text));
  const lines = text.split('\n').filter(line => !standalone.has(line.trim()));
  return { text: lines.join('\n').trim(), urls };
}
