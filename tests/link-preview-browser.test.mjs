import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { webcrypto } from 'node:crypto';

function compile(file, imports = {}, globals = {}) {
  const module = { exports: {} };
  const source = readFileSync(new URL(file, import.meta.url), 'utf8').replaceAll('import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY', '"public-test-key"');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText,
    { module, exports: module.exports, require: name => imports[name], URL, Request, Response, AbortSignal, TextDecoder, TextEncoder, btoa, crypto: webcrypto, ...globals });
  return module.exports;
}
const links = compile('../src/lib/messageLinks.ts');
test('Meet shortcuts accept HTTPS meeting codes and drop private query strings', () => {
  const code = 'https://meet.google.com/abc-defg-hij';
  for (const text of [code, code.toUpperCase(), code+'/',code+'?authuser=1&hs=122#room']) {
    assert.equal(links.googleMeetUrl(text),code);
  }
  const parts = links.splitMessageLinks('Class today (' + code + ').');
  assert.equal(links.googleMeetUrl(parts.find(p=>p.url).text),code);
  for (const bad of ['http://meet.google.com/abc-defg-hij','https://meet.google.com.example.org/abc-defg-hij',
    'https://meet.google.com@other.invalid/abc-defg-hij','https://other.invalid@meet.google.com/abc-defg-hij',
    'https://meet.google.com:8443/abc-defg-hij',code+'/other',code+'x',code+'\\next','javascript:'+code,
    'https://meet.google.com/lookup/abc-defg-hij','https://meet.google.com/new']) {
    assert.equal(links.googleMeetUrl(bad),null,bad);
  }
});

const policy = compile('../src/lib/linkPolicy.ts', { './messageLinks': links });

test('owned links use known internal routes without accepting lookalikes or downloads', () => {
  assert.equal(policy.internalAppPath('https://studdybuddyapp.com/', 'http://localhost:8080'), '/');
  assert.equal(policy.internalAppPath('https://www.studdybuddyapp.com/invite/hello?x=1', 'https://studdybuddyapp.com'), '/invite/hello?x=1');
  assert.equal(policy.internalAppPath('https://studdybuddyapp.com.evil.org/', 'https://studdybuddyapp.com'), null);
  assert.equal(policy.internalAppPath('https://studdybuddyapp.com/downloads/StudyGram.mobileconfig', 'https://studdybuddyapp.com'), null);
  assert.equal(policy.internalAppPath('https://studdybuddyapp.com:9999/', 'https://studdybuddyapp.com'), null);
});

test('preview fetches reject unsafe protocols, IPs, ports, local names and credential URLs', () => {
  for (const value of ['http://github.com/', 'https://127.0.0.1', 'https://2130706433', 'https://[::1]', 'https://server.local', 'https://intranet', 'https://github.com:8080', 'https://user:secret@github.com', 'https://github.com/?access_token=secret', 'https://github.com/?X-Amz-Signature=secret', 'javascript:alert(1)']) {
    assert.equal(policy.publicPreviewUrl(value), null, value);
  }
  assert.equal(policy.publicPreviewUrl('https://github.com/ionic-team#readme'), 'https://github.com/ionic-team');
});

test('private, reserved and ambiguous DNS addresses fail closed', () => {
  for (const ip of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.1.1', '198.18.0.1', '192.0.2.1', '203.0.113.5', '224.0.0.1', '999.1.1.1', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', '2001:db8::1', '2002:7f00:1::']) assert.equal(policy.isPublicAddress(ip), false, ip);
  for (const ip of ['1.1.1.1', '8.8.8.8', '2606:4700::1111', '2001:4860:4860::8888']) assert.equal(policy.isPublicAddress(ip), true, ip);
});

function worker(fetcher) { return compile('../worker/index.ts', { '../src/lib/linkPolicy': policy }, { fetch: fetcher }); }
const dnsReply = data => Response.json({ Status: 0, Answer: [{ type: 1, data }] });
test('a mixed public/private DNS response is refused before requesting the page', async () => {
  let pages = 0;
  const fetcher = async url => {
    if (url.startsWith('https://cloudflare-dns.com')) return url.endsWith('type=A') ? dnsReply('1.1.1.1') : dnsReply('10.0.0.1');
    pages++; return new Response('bad');
  };
  await assert.rejects(worker(fetcher).validateDestination('https://www.who.int', AbortSignal.timeout(1000), fetcher), /Private destination/);
  assert.equal(pages, 0);
});

test('redirects are revalidated and never carry authorization or cookies', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    if (url.startsWith('https://cloudflare-dns.com')) return dnsReply('1.1.1.1');
    calls.push({ url, options });
    return new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/private' } });
  };
  await assert.rejects(worker(fetcher).fetchPage('https://www.who.int', AbortSignal.timeout(1000), fetcher), /Unsupported destination/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.redirect, 'manual');
  assert.equal(calls[0].options.credentials, 'omit');
  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('signed-out preview calls and untrusted CORS origins cannot fetch metadata', async () => {
  let requests = 0;
  const api = worker(async () => { requests++; throw new Error('Unexpected network'); }).default;
  const env = { ASSETS: { fetch: async () => new Response('asset') } };
  const ctx = { waitUntil() {} };
  assert.equal((await api.fetch(new Request('https://studdybuddyapp.com/api/link-preview', { method: 'POST', body: '{}' }), env, ctx)).status, 401);
  assert.equal((await api.fetch(new Request('https://studdybuddyapp.com/api/link-preview', { method: 'OPTIONS', headers: { Origin: 'https://evil.org' } }), env, ctx)).status, 403);
  const options = await api.fetch(new Request('https://studdybuddyapp.com/api/link-preview', { method: 'OPTIONS', headers: { Origin: 'capacitor://localhost' } }), env, ctx);
  assert.equal(options.status, 204); assert.equal(options.headers.get('Access-Control-Allow-Origin'), 'capacitor://localhost');
  const androidOptions = await api.fetch(new Request('https://studdybuddyapp.com/api/link-preview', { method: 'OPTIONS', headers: { Origin: 'https://localhost' } }), env, ctx);
  assert.equal(androidOptions.status, 204);
  assert.equal(requests, 0);
  assert.equal(await (await api.fetch(new Request('https://studdybuddyapp.com/install'), env, ctx)).text(), 'asset');
});

test('upstream pages are size-limited, HTML-only, and stop after the head', async () => {
  const w = worker();
  await assert.rejects(w.limitedHtml(new Response('binary', { headers: { 'content-type': 'image/png' } })), /No public HTML/);
  await assert.rejects(w.limitedHtml(new Response('a'.repeat(600000), { headers: { 'content-type': 'text/html' } })), /Page too large/);
  assert.equal(await w.limitedHtml(new Response('<head><title>Study</title></head>', { headers: { 'content-type': 'text/html' } })), '<head><title>Study</title></head>');
});

test('native browser only opens validated links on a native platform', async () => {
  let native = false; const calls = [];
  const module = compile('../src/lib/openNativeLink.ts', { '@capacitor/core': { Capacitor: { isNativePlatform: () => native } }, './messageLinks': links, '@capacitor/browser': { Browser: { open: async options => calls.push(options) } } });
  assert.equal(await module.openNativeLink('https://github.com'), false);
  native = true; assert.equal(await module.openNativeLink('javascript:alert(1)'), false);
  assert.equal(await module.openNativeLink('https://github.com'), true);
  assert.equal(calls.length, 1); assert.equal(calls[0].presentationStyle, 'fullscreen');
});

test('cards show the local StudyGram logo and never load third-party URLs as pictures', async () => {
  const previews = compile('../src/lib/linkPreview.ts', { './messageLinks': links, './linkPolicy': policy });
  assert.equal(previews.basicLinkPreview('https://studdybuddyapp.com/').image, '/brand/studygram-512.png');
  for (const value of ['https://youtube.com/shorts/abcdefghijk', 'https://github.com/', 'https://studdybuddyapp.com.evil.org']) {
    assert.equal(previews.basicLinkPreview(value).image, undefined);
    assert.equal(await previews.smallPicture(value), undefined);
  }
  assert.equal(await previews.smallPicture('data:image/svg+xml;base64,AAAA'), undefined);
});

test('card layout removes standalone URLs once, keeps captions, Meet shortcuts, email and excess links', () => {
  const card = links.messageCards('Week 4\nhttps://nursesrevisionuganda.com\nwww.example.org/abc\nhttps://example.net/notes', true);
  assert.equal(card.text, 'Week 4\nhttps://example.net/notes');
  assert.equal(card.urls.join(','), 'https://nursesrevisionuganda.com/,https://www.example.org/abc');
  assert.equal(links.messageCards('nursesrevisionuganda.com', true).text, '');
  assert.equal(links.messageCards('https://meet.google.com/abc-defg-hij', true).urls.length, 0);
  assert.equal(links.messageCards('a@example.org filename.webm 1.0.3', false).urls.length, 0);
  const line = 'Read https://en.wikipedia.org/wiki/Pressure_(physics).';
  assert.equal(links.messageCards(line, false).text, line);
  assert.equal(links.messageCards(line, false).urls[0], line.slice(5, -1));
});

test('no automatic fetch for sensitive links or meeting codes', () => {
  for (const tail of ['?jwt=x', '?pwd=x', '?key=x', '?sig=x', '/auth/callback', '/invite/123', '/reset-password', '/unsubscribe/x']) {
    assert.equal(policy.publicPreviewUrl('https://example.org' + tail), null);
  }
  assert.equal(policy.publicPreviewUrl('https://meet.google.com/abc-defg-hij'), null);
});

test('image proxy limits streamed size, rejects HTML and SVG, and sends raster data inline', async () => {
  const w = worker();
  const pic = (value, type = 'image/png') => new Response(value, { headers: { 'content-type': type } });
  assert.equal(await w.inlineThumbnail(pic('abc')), 'data:image/png;base64,YWJj');
  assert.equal(await w.inlineThumbnail(pic('abc', 'image/svg+xml')), undefined);
  assert.equal(await w.inlineThumbnail(pic('abc', 'text/html')), undefined);
  assert.equal(await w.inlineThumbnail(pic('a'.repeat(512 * 1024 + 1))), undefined);
});

test('native previews use only the pinned endpoint, skip private chats by default and never persist a private request', async () => {
  let calls = 0;
  const store = new Map();
  const location = { hostname: 'localhost', origin: 'https://localhost' };
  const api = compile('../src/lib/linkPreview.ts', {
    './messageLinks': links, './linkPolicy': policy,
    '@capacitor/core': { Capacitor: { isNativePlatform: () => true } },
    'idb-keyval': { get: async key => store.get(key), set: async (key, value) => store.set(key, value) },
    '@/integrations/supabase/client': { supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: 'one' }, access_token: 'private-test-token' } } }) } } },
  }, { navigator: { onLine: true }, window: { location }, fetch: async (url, options) => {
    assert.equal(url, 'https://studygram-link-previews.juliustusing1.workers.dev/api/link-preview');
    assert.equal(options.redirect,'error'); assert.equal(options.credentials,'omit');
    assert.equal(options.body, JSON.stringify({url:'https://www.nhs.uk/'}));
    calls++;
    return Response.json({ title: 'Class notes', url: 'https://evil.org', thumbnail: 'https://tracker.example.org/pixel' });
  } });
  const url = 'https://www.nhs.uk/#secret';
  for (const opts of [{ encrypted: true }, { allowNetwork: false }, { owner: 'another' }]) await api.loadLinkPreview(url, opts);
  assert.equal(calls, 0);
  const privateCard = await api.loadLinkPreview(url, { encrypted: true, allowNetwork: true });
  assert.equal(calls, 1); assert.equal(store.size, 0); assert.equal(privateCard.url, url); assert.equal(privateCard.image, undefined);
  location.hostname = 'lookalike.org'; location.origin = 'https://lookalike.org';
  await api.loadLinkPreview(url);
  assert.equal(calls, 1);
});

test('preview metadata is reused offline and never crosses account caches or persists credentials', async () => {
  const store = new Map(); let account = 'me'; let requests = 0;
  const navigator = { onLine: true };
  const previews = compile('../src/lib/linkPreview.ts', {
    './messageLinks': links, './linkPolicy': policy,
    'idb-keyval': { get: async key => store.get(key), set: async (key, value) => store.set(key, value) },
    '@/integrations/supabase/client': { supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: account }, access_token: 'private-test-token' } } }) } } },
  }, { navigator, window: { location: { hostname: 'studdybuddyapp.com', origin: 'https://studdybuddyapp.com' } }, fetch: async (url, options) => {
    requests++; assert.equal(url, '/api/link-preview'); assert.equal(options.headers.Authorization, 'Bearer private-test-token');
    return Response.json({ title: 'Real page title', description: 'Description', image: 'javascript:alert(1)', favicon: 'https://127.0.0.1/icon.png' });
  } });
  const loaded = await previews.loadLinkPreview('https://www.who.int/ionic-team');
  assert.equal(loaded.title, 'Real page title'); assert.equal(loaded.image, undefined); assert.equal(loaded.favicon, undefined);
  navigator.onLine = false;
  assert.equal((await previews.loadLinkPreview('https://www.who.int/ionic-team')).title, 'Real page title');
  assert.equal((await previews.loadLinkPreview('https://www.who.int/ionic-team#second')).url, 'https://www.who.int/ionic-team#second');
  account = 'other'; assert.notEqual((await previews.loadLinkPreview('https://www.who.int/ionic-team')).title, 'Real page title');
  assert.equal(requests, 1); assert.doesNotMatch(JSON.stringify(Array.from(store.values())), /private-test-token|public-test-key/);
});

test('authentication and rate failures never reach a destination website', async () => {
  let authStatus = 401; let limited = false; const requests = [];
  const api = worker(async url => { requests.push(url); return authStatus === 401 ? new Response('', { status: 401 }) : Response.json({ id: 'verified-user' }); }).default;
  const env = { PREVIEW_RATE: { limit: async () => ({ success: !limited }) } };
  const request = () => new Request('https://studdybuddyapp.com/api/link-preview', { method: 'POST', headers: { Authorization: 'Bearer token', apikey: 'public-test-key' }, body: JSON.stringify({ url: 'https://github.com' }) });
  assert.equal((await api.fetch(request(), env, { waitUntil() {} })).status, 401);
  authStatus = 200; limited = true;
  assert.equal((await api.fetch(request(), env, { waitUntil() {} })).status, 429);
  assert.ok(requests.every(url => url === 'https://plhzfgfrlxywxaccewyh.supabase.co/auth/v1/user'));
});

test('only an approved page or picture may use the service, including on every redirect',async()=>{
  for(const url of ['https://random.edu/','https://www.who.int.unrelated.com/','https://www.who.int./','https://i.ytimg.com/']){
    assert.equal(policy.approvedPreview(url),null);
  }
  for(const url of ['https://nursesrevisionuganda.com/','https://www.nhs.uk/','https://www.youtube.com/']){
    assert.equal(policy.approvedPreview(url),url);
  }
  assert.equal(policy.approvedPreview('https://i.ytimg.com/art.jpg',true),'https://i.ytimg.com/art.jpg');
  const calls=[];
  const send=async url=>{
    calls.push(url);
    if(url.startsWith('https://cloudflare-dns.com'))return dnsReply('1.1.1.1');
    return new Response(null,{status:302,headers:{location:'https://unrelated.com/redirect'}});
  };
  const api=worker(send);
  await assert.rejects(api.fetchPage('https://unrelated.com/',AbortSignal.timeout(1000),send),/Unsupported/);
  assert.equal(calls.length,0);
  await assert.rejects(api.fetchPage('https://www.nhs.uk/',AbortSignal.timeout(1000),send),/Unsupported/);
  assert.equal(calls.length,3);
  assert.ok(calls.every(url=>!url.includes('unrelated')));
});
test('a local domain card preserves a non-approved link without asking for credentials or metadata',async()=>{
  const previews=compile('../src/lib/linkPreview.ts',{'./messageLinks':links,'./linkPolicy':policy});
  const link='https://unrelated.com/course#intro';
  assert.equal((await previews.loadLinkPreview(link)).url,link);
});

test('email gateway stays disabled until configured and isolates and throttles code requests',async()=>{
 const calls=[],pending=[];
 const worker=compile('../worker/index.ts',{}, {fetch:async(url,init)=>{calls.push({url,init});return new Response(null,{status:202})}}).default;
 const allow={limit:async()=>({success:true})},deny={limit:async()=>({success:false})};
 const quota={prepare(){return {bind(){return this}}},async batch(){return [{},{meta:{changes:1}}]}};
 const env={TITAN_GATE:'server-test',MAIL_QUOTA:quota,RESET_NETWORK:allow,RESET_EMAIL:allow,RESET_ALL:allow};
 const home='https://studdybuddyapp.com',mail='Student+test@invalid.example';
 const send=async(custom={},origin=home,email=mail)=>{
   const body=JSON.stringify({email});
   const req=new Request(home+'/api/request-code',{method:'POST',body,headers:{
     Origin:origin,'Content-Type':'application/json','Content-Length':String(body.length),
     'CF-Connecting-IP':'192.0.2.2',Cookie:'private',Authorization:'Bearer local-user'}});
   return worker.fetch(req,{...env,...custom},{waitUntil:p=>pending.push(p)});
 };
 assert.equal((await send({TITAN_GATE:undefined})).status,404);
 assert.equal((await send({MAIL_QUOTA:undefined})).status,404);
 assert.equal((await send({MAIL_QUOTA:{...quota,batch:async()=>{throw Error('offline')}}})).status,503);
 assert.equal((await send({},'https://other.invalid')).status,403);
 assert.equal((await send({},home,'x@test.com,extra@test.com')).status,400);
 for(const k of ['RESET_NETWORK','RESET_EMAIL','RESET_ALL'])assert.equal((await send({[k]:deny})).status,429);
 assert.equal(calls.length,0);
 const res=await send();
 assert.equal(res.status,202);
 assert.equal(await res.text(),'');
 await Promise.all(pending);
 assert.equal(calls.length,1);
 assert.equal(calls[0].init.redirect,'manual');
 assert.equal(calls[0].init.credentials,'omit');
 assert.equal(calls[0].url,'https://plhzfgfrlxywxaccewyh.supabase.co/functions/v1/request-password-code');
 assert.deepEqual(JSON.parse(calls[0].init.body),{email:mail.toLowerCase()});
 assert.deepEqual(Object.keys(calls[0].init.headers).sort(),['Content-Type','X-StudyGram-Gate']);
});
