import { supabase } from '@/integrations/supabase/client';

// Keep a permanent, non-public identity in messages, PDF notes and file caches.
// Disposable read URLs belong only to the current media element or download.
const bucket = 'study-files';
const base = new URL(import.meta.env.VITE_SUPABASE_URL).origin;
const prefix = base + '/storage/v1/object/authenticated/' + bucket + '/';
const pathPattern = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|txt|doc|docx|jpe?g|gif|webp|png|mp3|webm|ogg|wav|mp4|m4a)$/;
const inflight = new Map<string, Promise<string>>();

export async function uploadAttachment(owner: string, file: Blob, extension: string) {
  const path = owner + '/' + crypto.randomUUID() + '.' + extension.toLowerCase().replace(/^\./,'');
  if (!pathPattern.test(path) || !file.size || file.size > 50 * 1024 * 1024) {
    throw new Error('Use a supported, non-empty attachment up to 50 MB.');
  }
  const contentType = (file.type || 'audio/webm').split(';')[0].trim();
  const { error } = await supabase.storage.from(bucket).upload(path, file.slice(0, file.size, contentType), {
    contentType, cacheControl: '0', upsert: false,
  });
  if (error) throw error;
  return prefix + path;
}

export async function attachmentSource(url: string): Promise<string> {
  if (!url.startsWith(prefix)) return url;
  const path = url.slice(prefix.length);
  if (!pathPattern.test(path)) throw new Error('Invalid attachment.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Reconnect to open this file.');
  const key = session.user.id + ':' + path;
  const existing = inflight.get(key);
  if (existing) return existing;
  const request = (async () => {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 1800);
    if (error || !data?.signedUrl || new URL(data.signedUrl).origin !== base)
      throw new Error('Unable to open this file. Check your connection and chat access.');
    return data.signedUrl;
  })();
  inflight.set(key, request);
  try { return await request; } finally { inflight.delete(key); }
}

export function fetchAttachment(url: string, init?: RequestInit) {
  if (!url.startsWith(prefix)) return fetch(url,init);
  return attachmentSource(url).then(src => fetch(src, { ...init, credentials:'omit', cache:'no-store', redirect:'error', referrerPolicy:'no-referrer' }));
}
