import { supabase } from '@/integrations/supabase/client';

// Keep a permanent, non-public identity in messages, PDF notes and file caches.
// Only requests to our exact storage prefix may carry the current access token.
const bucket = 'study-files';
const base = new URL(import.meta.env.VITE_SUPABASE_URL).origin;
const prefix = base + '/storage/v1/object/authenticated/' + bucket + '/';
const legacyPrefix = base + '/storage/v1/object/public/chat-media/';

// Existing message URLs are also the keys for offline copies, PDF notes and audio progress.
// Recheck a live post before network reads, without sending credentials to a public URL.
async function checkLegacy(url: string, signal?: AbortSignal | null) {
  if (signal?.aborted || new URL(url).href !== url || url.length>2048) throw new Error('Invalid attachment.');
  const {data,error}=await supabase.rpc('study_legacy_file_visible',{original:url});
  if (signal?.aborted || error || data!==true) throw new Error('Check your connection and chat access.');
}

const pathPattern = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|txt|doc|docx|jpe?g|gif|webp|png|mp3|webm|ogg|wav|mp4|m4a)$/;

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

type FileRequest = { signal?: AbortSignal; metadata?: boolean; thumbnail?: boolean };

export async function fetchAttachment(url: string, init?: RequestInit) {
  if (url.startsWith(legacyPrefix)) {
    await checkLegacy(url,init?.signal);
    const range=new Headers(init?.headers).get('Range');
    return fetch(url,{headers:range?{Range:range}:undefined,signal:init?.signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
  }
  if (!url.startsWith(prefix)) return fetch(url,init);
  const path = url.slice(prefix.length);
  if (!pathPattern.test(path) || new URL(url).href !== url || !base.startsWith('https://')) {
    throw new Error('Invalid attachment.');
  }
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Reconnect to open this file.');
  const headers = new Headers({
    Authorization: 'Bearer ' + session.access_token,
    apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  });
  const range = new Headers(init?.headers).get('Range');
  if (range) headers.set('Range',range);
  return fetch(url, {
    method:'GET', headers, signal:init?.signal, credentials:'omit', cache:'no-store',
    redirect:'error', referrerPolicy:'no-referrer',
  });
}

// Recheck storage access on every network open. Neither a URL with a reusable
// token nor the session is passed to a media element or PDF worker.
export async function attachmentFile(url:string, options:FileRequest = {}):Promise<string | Blob> {
  if (url.startsWith(legacyPrefix)) await checkLegacy(url,options.signal);
  if (!url.startsWith(prefix)) return url;
  const {signal,metadata,thumbnail}=options;
  const limit = metadata ? 512 * 1024 : thumbnail ? 5 * 1024 * 1024 : 50 * 1024 * 1024;
  const response = await fetchAttachment(url, {
    signal, headers: metadata ? {Range:'bytes=0-' + (limit-1)} : undefined,
  });
  const size = response.headers.get('Content-Length');
  if (!response.ok || (!metadata && response.status===206) ||
      ((metadata || thumbnail) && (size===null || Number(size)>limit))) {
    void response.body?.cancel().catch(()=>{});
    throw new Error('Unable to open this file. Check your connection and chat access.');
  }
  const file = await response.blob();
  if (!file.size || file.size>limit || signal?.aborted) throw new Error('File unavailable.');
  return file;
}

// The caller owns the lifetime of a private media URL. Existing local and
// legacy public URLs stay under the control of their original owner.
export async function attachmentSource(url:string, options:FileRequest = {}):Promise<string> {
  const file=await attachmentFile(url,options);
  if (typeof file==='string') return file;
  if (options.signal?.aborted) throw new Error('File closed.');
  const src=URL.createObjectURL(file);
  options.signal?.addEventListener('abort',()=>URL.revokeObjectURL(src),{once:true});
  return src;
}
