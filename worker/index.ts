import { approvedPreview, isPublicAddress, publicPreviewUrl } from '../src/lib/linkPolicy';

declare const HTMLRewriter: any;
type RateLimit = { limit: (request: {key:string}) => Promise<{success:boolean}> };
type Statement = {bind(...values:(string|number)[]): Statement};
type MailQuota = {
  prepare(sql:string): Statement;
  batch(statements:Statement[]): Promise<Array<{meta:{changes:number}}>>;
};
type Env = {
  MAIL_QUOTA?: MailQuota;
  TITAN_GATE?: string;
  RESET_NETWORK?: RateLimit;
  RESET_EMAIL?: RateLimit;
  RESET_ALL?: RateLimit;
  ASSETS?: { fetch: (request: Request) => Promise<Response> };
  PREVIEW_RATE: { limit: (value: { key: string }) => Promise<{ success: boolean }> };
};
const AUTH_ORIGIN = 'https://plhzfgfrlxywxaccewyh.supabase.co';
const MAX_HTML = 512 * 1024;
const ALLOWED_ORIGINS = new Set(['https://studdybuddyapp.com', 'https://www.studdybuddyapp.com', 'https://localhost', 'http://localhost', 'capacitor://localhost', 'http://localhost:8080', 'http://127.0.0.1:8080']);
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

export async function validateDestination(value: string, signal: AbortSignal, fetcher = fetch, picture = false): Promise<string> {
  const safe = approvedPreview(value,picture);
  if (!safe) throw new Error('Unsupported destination');
  const host = new URL(safe).hostname;
  const answers = await Promise.all(['A', 'AAAA'].map(async type => {
    const response = await fetcher(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, {
      headers: { Accept: 'application/dns-json' }, signal, redirect: 'manual', credentials: 'omit',
    });
    if (!response.ok) throw new Error('DNS unavailable');
    const result = await response.json() as { Status?: number; Answer?: { type: number; data: string }[] };
    if (result.Status !== 0) throw new Error('DNS unavailable');
    return (result.Answer || []).filter(answer => answer.type === 1 || answer.type === 28).map(answer => answer.data);
  }));
  const addresses = answers.flat();
  if (!addresses.length || addresses.some(ip => !isPublicAddress(ip))) throw new Error('Private destination');
  return safe;
}

export async function fetchPage(value: string, signal: AbortSignal, fetcher = fetch, accept = 'text/html'): Promise<{ response: Response; url: string }> {
  let next = value;
  for (let hop = 0; hop < 4; hop++) {
    const url = await validateDestination(next, signal, fetcher, accept.startsWith('image/'));
    // Never forward StudyGram cookies, authorization, or a user's browser headers.
    const response = await fetcher(url, { signal, redirect: 'manual', credentials: 'omit', headers: { Accept: accept, 'User-Agent': 'StudyGram-LinkPreview/1.0' } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw new Error('Invalid redirect');
      next = new URL(location, url).href;
      continue;
    }
    return { response, url };
  }
  throw new Error('Too many redirects');
}

export async function limitedHtml(response: Response): Promise<string> {
  if (!response.ok || !/text\/html|application\/xhtml\+xml/i.test(response.headers.get('content-type') || '')) {
    await response.body?.cancel();
    throw new Error('No public HTML');
  }
  const reader = response.body?.getReader();
  if (!reader) return '';
  let bytes = 0;
  let html = '';
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_HTML) throw new Error('Page too large');
      html += decoder.decode(value, { stream: true });
      if (/<\/head\s*>/i.test(html)) break;
    }
    return html + decoder.decode();
  } finally { await reader.cancel(); }
}

// Fetch the picture here so a pasted link cannot make each reader's phone
// contact a tracking pixel or follow an unchecked redirect on their own network.
const MAX_IMAGE = 512 * 1024;
export async function inlineThumbnail(response: Response): Promise<string | undefined> {
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!response.ok || !type || !/^image\/(?:png|jpeg|webp|gif|avif|x-icon|vnd\.microsoft\.icon)$/.test(type)
    || Number(response.headers.get('content-length')) > MAX_IMAGE) {
    await response.body?.cancel();
    return;
  }
  const reader = response.body?.getReader();
  if (!reader) return;
  let binary = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (binary.length + value.length > MAX_IMAGE) return;
      for (let i = 0; i < value.length; i += 8192) binary += String.fromCharCode(...value.subarray(i, i + 8192));
    }
  } finally { await reader.cancel(); }
  return binary ? 'data:' + type + ';base64,' + btoa(binary) : undefined;
}

function decodeEntities(text: string) {
  const named: Record<string,string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’' };
  return text.replace(/&(#[0-9]{1,7}|#x[\da-f]{1,6}|[a-z]+);/gi, (raw, key: string) => {
    if (!key.startsWith('#')) return named[key.toLowerCase()] ?? raw;
    const n = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2),16) : Number(key.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : raw;
  });
}

export async function extractPreview(html: string, url: string) {
  const tags: Record<string, string> = Object.create(null);
  let title = '';
  let icon = '';
  const clean = (text: string, max: number) => decodeEntities(text).replace(/[\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  const rewrite = new HTMLRewriter()
    .on('meta', { element(element: any) {
      const key = (element.getAttribute('property') || element.getAttribute('name') || '').toLowerCase();
      const content = element.getAttribute('content');
      if (content && !tags[key]) tags[key] = content.slice(0, 2048);
    } })
    .on('title', { text(chunk: any) { title += chunk.text; } })
    .on('link', { element(element: any) {
      const rel = element.getAttribute('rel') || '';
      if (/^apple-touch-icon$/i.test(rel) || (!icon && /^(?:shortcut )?icon$/i.test(rel))) icon = element.getAttribute('href') || '';
    } });
  await rewrite.transform(new Response(html)).text();
  const asset = (value: string) => { try { return value ? publicPreviewUrl(new URL(decodeEntities(value), url).href) : null; } catch { return null; } };
  return {
    title: clean(tags['og:title'] || tags['twitter:title'] || title || new URL(url).hostname, 200),
    description: clean(tags['og:description'] || tags['twitter:description'] || tags.description || '', 300),
    image: [tags['og:image:secure_url'], tags['og:image'], tags['og:image:url'], tags['twitter:image'], tags['twitter:image:src']]
      .map(asset).find(Boolean) || undefined,
    favicon: asset(icon || '/favicon.ico') || undefined,
  };
}

export async function handleRequest(request: Request, env: Env, ctx: { waitUntil: (promise: Promise<unknown>) => void }): Promise<Response> {
    if (new URL(request.url).pathname === '/api/request-code') {
      try { return await requestCode(request,env,ctx); }
      catch { return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}}); }
    }
    if (new URL(request.url).pathname !== '/api/link-preview') return env.ASSETS ? env.ASSETS.fetch(request) : json({ error: 'Not found' }, 404);
    if (request.method !== 'POST') return json({ error: 'Use POST' }, 405);
    const authorization = request.headers.get('authorization') || '';
    const apikey = request.headers.get('apikey') || '';
    if (!/^Bearer \S+$/.test(authorization) || !apikey || apikey.length > 2048) return json({ error: 'Sign in required' }, 401);
    const signal = AbortSignal.timeout(10000);
    try {
      const auth = await fetch(`${AUTH_ORIGIN}/auth/v1/user`, { headers: { authorization, apikey }, redirect: 'manual', signal });
      if (!auth.ok) return json({ error: 'Sign in required' }, 401);
      const user = await auth.json() as { id?: string };
      if (!user.id) return json({ error: 'Sign in required' }, 401);
      if (!(await env.PREVIEW_RATE.limit({ key: `studygram-preview:${user.id}` })).success) return json({ error: 'Try again shortly' }, 429);
      if (Number(request.headers.get('content-length') || 0) > 4096) return json({ error: 'Request too large' }, 413);
      const reader = request.body?.getReader();
      if (!reader) return json({ error: 'Missing URL' }, 400);
      let body = ''; let size = 0;
      const decoder = new TextDecoder();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 4096) return json({ error: 'Request too large' }, 413);
          body += decoder.decode(value, { stream: true });
        }
        body += decoder.decode();
      } finally { await reader.cancel(); }
      const value = JSON.parse(body).url;
      if (typeof value !== 'string' || !publicPreviewUrl(value)) return json({ error: 'Public HTTPS links only' }, 400);
      if (!approvedPreview(value)) return json({ title: new URL(value).hostname, description: '' });
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(publicPreviewUrl(value)!));
      const hash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
      const cacheKey = new Request(`${new URL(request.url).origin}/__preview-cache/approved-v1/${hash}`);
      const cache = (caches as unknown as { default: Cache }).default;
      const cached = await cache.match(cacheKey);
      if (cached) return json(await cached.json());
      const source = new URL(value);
      const video = /^(?:(?:www|m)\.)?youtube\.com$/.test(source.hostname)
        ? source.searchParams.get('v') || source.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]+)/)?.[1]
        : source.hostname === 'youtu.be' ? source.pathname.slice(1) : null;
      const poster = video && /^[\w-]{11}$/.test(video) ? 'https://i.ytimg.com/vi/' + video + '/hqdefault.jpg' : undefined;
      let preview: { title: string; description?: string; image?: string; favicon?: string; thumbnail?: string; iconOnly?: boolean };
      try {
        const page = await fetchPage(value, signal);
        preview = await extractPreview(await limitedHtml(page.response), page.url);
      } catch (error) {
        if (!poster) throw error;
        preview = { title: 'YouTube video' };
      }
      const picture = poster || preview.image;
      const icon = preview.favicon;
      delete preview.image;
      delete preview.favicon;
      for (const candidate of [picture, icon]) {
        if (!candidate || signal.aborted) continue;
        try {
          const asset = await fetchPage(candidate, signal, fetch, 'image/png,image/jpeg,image/webp,image/avif,image/*');
          preview.thumbnail = await inlineThumbnail(asset.response);
          if (preview.thumbnail) {
            preview.iconOnly = candidate !== picture;
            break;
          }
        } catch { /* A missing or blocked image must not hide a useful page title. */ }
      }
      const { title, description, thumbnail, iconOnly } = preview;
      const card = { title, description, thumbnail, iconOnly };
      ctx.waitUntil(cache.put(cacheKey, Response.json(card, { headers: { 'Cache-Control': 'public, max-age=86400' } })));
      return json(card);
    } catch { return json({ error: 'Preview unavailable' }, 422); }
}

// A single D1 transaction reserves a slot before any delivery work. A failed
// or uncertain attempt still counts, including for an unknown address. There
// is no deferred send that could invalidate a newer reset link.
async function reserveCode(db:MailQuota,tag:string){
  const [,reservation]=await db.batch([
    db.prepare('DELETE FROM reset_attempts WHERE requested_at <= unixepoch()-86400'),
    db.prepare(`INSERT INTO reset_attempts(requested_at,recipient)
      SELECT unixepoch(), ?1
      WHERE NOT EXISTS (SELECT 1 FROM reset_attempts WHERE recipient=?1 AND requested_at>unixepoch()-60)
        AND (SELECT count(*) FROM reset_attempts WHERE recipient=?1 AND requested_at>unixepoch()-3600)<3
        AND (SELECT count(*) FROM reset_attempts WHERE recipient=?1)<6
        AND (SELECT count(*) FROM reset_attempts WHERE requested_at>unixepoch()-60)<12
        AND (SELECT count(*) FROM reset_attempts WHERE requested_at>unixepoch()-3600)<50
        AND (SELECT count(*) FROM reset_attempts)<300`).bind(tag),
  ]);
  return reservation.meta.changes===1;
}

// The browser never receives the function credential or a delivery result.
async function requestCode(request:Request,env:Env,ctx:{waitUntil:(task:Promise<unknown>)=>void}){
  const reply=(status:number)=>new Response(null,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  const url=new URL(request.url);
  if(!['https://studdybuddyapp.com','https://www.studdybuddyapp.com'].includes(url.origin) || url.search ||
    !env.TITAN_GATE || !env.MAIL_QUOTA || !env.RESET_NETWORK || !env.RESET_EMAIL || !env.RESET_ALL)return reply(404);
  if(request.method==='GET')return reply(204);
  if(request.method!=='POST'||request.headers.get('origin')!==url.origin)return reply(403);
  if(request.headers.get('content-type')!=='application/json')return reply(415);
  const size=Number(request.headers.get('content-length'));
  if(!size||size>512)return reply(413);
  const ip=request.headers.get('cf-connecting-ip');
  if(!ip || !(await env.RESET_NETWORK.limit({key:ip})).success)return reply(429);
  const body=await request.json().catch(()=>null) as {email?:string}|null;
  const email=typeof body?.email==='string'?body.email.toLowerCase().trim():'';
  if(email.length>254 || !/^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)) return reply(400);
  const utf8=new TextEncoder();
  const secret=await crypto.subtle.importKey('raw',utf8.encode(env.TITAN_GATE),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const digest=await crypto.subtle.sign('HMAC',secret,utf8.encode('studygram:recovery:quota:v1:'+email));
  const key=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  if(!(await env.RESET_EMAIL.limit({key})).success || !(await env.RESET_ALL.limit({key:'codes'})).success)return reply(429);
  if(!await reserveCode(env.MAIL_QUOTA,key))return reply(429);
  // Do not follow a redirect with the private gate. Our deployed Workers
  // compatibility date accepts manual redirects, and rejects 'error' before I/O.
  ctx.waitUntil(fetch(AUTH_ORIGIN+'/functions/v1/request-password-code',{
    method:'POST',redirect:'manual',credentials:'omit',signal:AbortSignal.timeout(26000),
    headers:{'Content-Type':'application/json','X-StudyGram-Gate':env.TITAN_GATE},
    body:JSON.stringify({email}),
  }).then(async response=>{
    // Do not log addresses, server details or recipient outcomes.
    if(![204,202].includes(response.status))console.warn('Reset sender unavailable');
    await response.body?.cancel();
  }).catch(()=>{console.warn('Reset sender connection unavailable')}));

  return reply(202);
}

export default {
  async fetch(request: Request, env: Env, ctx: { waitUntil: (promise: Promise<unknown>) => void }): Promise<Response> {
    if (new URL(request.url).pathname === '/api/request-code') return handleRequest(request,env,ctx);
    if (new URL(request.url).pathname !== '/api/link-preview') return env.ASSETS ? env.ASSETS.fetch(request) : json({ error: 'Not found' }, 404);
    const origin = request.headers.get('origin');
    if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: 'Origin not allowed' }, 403);
    const response = request.method === 'OPTIONS' ? new Response(null, { status: 204 }) : await handleRequest(request, env, ctx);
    if (origin) {
      response.headers.set('Access-Control-Allow-Origin', origin);
      response.headers.set('Vary', 'Origin');
      response.headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      response.headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, apikey');
      response.headers.set('Access-Control-Max-Age', '600');
    }
    return response;
  },
};
