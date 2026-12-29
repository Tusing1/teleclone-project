import { Capacitor } from '@capacitor/core';
import { get, set } from 'idb-keyval';
import { supabase } from '@/integrations/supabase/client';
import { publicPreviewUrl, STUDYGRAM_HOSTS } from './linkPolicy';
import { safeWebUrl } from './messageLinks';

export interface LinkPreviewData {
  url: string;
  title: string;
  description?: string;
  image?: string;
  iconOnly?: boolean;
}
interface Options { owner?: string; encrypted?: boolean; allowNetwork?: boolean }
type Entry = { url: string; at: number; data: LinkPreviewData };
const pending = new Map<string, Promise<LinkPreviewData>>();
const DAY = 86400000;
let cacheWrites = Promise.resolve();

export function basicLinkPreview(value: string): LinkPreviewData | null {
  const safe = safeWebUrl(value);
  if (!safe) return null;
  const url = new URL(safe);
  if (STUDYGRAM_HOSTS.includes(url.hostname) && !url.port && url.protocol === 'https:') return {
    url: safe, title: url.pathname === '/profile' ? 'StudyGram profile' : 'StudyGram — study together',
    image: '/brand/studygram-512.png', iconOnly: true,
  };
  let title = url.pathname.slice(1);
  try { title = decodeURIComponent(title); } catch { /* Keep the original escaped path. */ }
  title = title.replace(/[\u202a-\u202e\u2066-\u2069]/g, '').replace(/\/+$/,'').replace(/\//g, ' › ');
  if (/^(?:(?:www|m)\.)?youtube\.com$|^youtu\.be$/.test(url.hostname)) title = 'YouTube video';
  return { url: safe, title: (title || 'Open website').slice(0, 160) };
}

function endpoint() {
  // A native token must never be sent to a shared link or configurable website.
  const { origin, hostname } = window.location;
  if (hostname === 'localhost' && Capacitor.isNativePlatform()) {
    return 'https://studygram-link-previews.juliustusing1.workers.dev/api/link-preview';
  }
  if (origin === 'https://studdybuddyapp.com' || origin === 'https://www.studdybuddyapp.com') return '/api/link-preview';
}

// Do not put the remote picture URL in an <img>. Only accept bounded inline
// raster data from our preview service, then store a much smaller static copy.
export async function smallPicture(image: unknown): Promise<string | undefined> {
  if (typeof image !== 'string' || image.length > 700000 ||
      !/^data:image\/(?:png|jpeg|gif|webp|avif|x-icon|vnd\.microsoft\.icon);base64,[a-z0-9+/]+=*$/i.test(image)) return;
  try {
    const img = new Image();
    img.src = image;
    await img.decode();
    const canvas = document.createElement('canvas');
    const ratio = Math.min(1, 320 / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL('image/webp', 0.8);
    if (result.length < 150000) return result;
  } catch { /* A corrupt picture should not hide the page title. */ }
}

export async function loadLinkPreview(value: string, options: Options = {}): Promise<LinkPreviewData> {
  const basic = basicLinkPreview(value);
  if (!basic) throw new Error('Unsupported link');
  const publicUrl = publicPreviewUrl(value);
  if (!publicUrl || basic.image || (options.encrypted && !options.allowNetwork)) return basic;
  const network = options.allowNetwork !== false && navigator.onLine;
  const session = network || (!options.owner && options.allowNetwork !== false) ? (await supabase.auth.getSession()).data.session : null;
  const owner = options.owner || session?.user.id;
  if (!owner || (session && session.user.id !== owner)) return basic;
  const key = 'link-previews:v2:' + owner;
  const requestKey = JSON.stringify([key, !!options.encrypted, network, basic.url]);
  if (pending.has(requestKey)) return pending.get(requestKey)!;
  const job = (async () => {
    let cached: Entry[] = [];
    if (!options.encrypted) {
      try { cached = await get(key) || []; } catch { /* Storage may be unavailable. */ }
    }
    const match = cached.find(item => item.url === publicUrl);
    // Always navigate to the original link, even on a cache hit for another fragment.
    const fallback = match ? { ...match.data, url: basic.url } : basic;
    if (!network || !session || (match && Date.now() - match.at < DAY)) return fallback;
    try {
      const api = endpoint();
      if (!api) return fallback;
      const response = await fetch(api, {
        method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(12000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
        body: JSON.stringify({ url: publicUrl }),
      });
      if (!response.ok) return fallback;
      const result = await response.json();
      const data = { ...basic };
      if (typeof result.title === 'string' && result.title.trim() && result.title !== new URL(publicUrl).hostname) data.title = result.title.slice(0, 200);
      if (typeof result.description === 'string') data.description = result.description.slice(0, 300);
      data.image = await smallPicture(result.thumbnail);
      data.iconOnly = result.iconOnly === true;
      if (options.encrypted) return data;
      const write = cacheWrites.then(async () => {
        const latest: Entry[] = await get(key) || [];
        // Strip the fragment from the stored copy too.
        const entry = { url: publicUrl, at: Date.now(), data: { ...data, url: publicUrl } };
        let remaining = 3000000;
        const items = [entry, ...latest.filter(item => item.url !== publicUrl)].slice(0, 100);
        await set(key, items.filter(item => (remaining -= item.data.image?.length || 0) >= 0));
      });
      cacheWrites = write.catch(() => {});
      await cacheWrites;
      return data;
    } catch { return fallback; }
  })();
  pending.set(requestKey, job);
  try { return await job; } finally { pending.delete(requestKey); }
}
