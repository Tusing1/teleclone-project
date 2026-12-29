import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { randomUUID } from 'node:crypto';

const host='https://example.invalid';
function load(file, context = {}) {
  const source=readFileSync(new URL('../'+file,import.meta.url),'utf8').replaceAll('import.meta.env.VITE_SUPABASE_URL',JSON.stringify(host))
    .replaceAll('import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY',JSON.stringify('public-key'));
  const module={exports:{}};
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{
    module,exports:module.exports,Headers,Response,TextDecoder,URL,URLSearchParams,crypto:{randomUUID},...context
  });
  return module.exports;
}

test('recovery callback ignores ordinary sessions, error fragments and incomplete links',()=>{
  const {recoveryRoute}=load('src/lib/recovery.ts');
  assert.equal(recoveryRoute('/','#type=signup&access_token=a&refresh_token=b'),null);
  assert.equal(recoveryRoute('/forgot-password','').mode,'request');
  for(const hash of ['','#type=signup&access_token=a&refresh_token=b','#type=recovery&access_token=a','#error=failed&type=recovery&access_token=a&refresh_token=b'])
    assert.equal(recoveryRoute('/reset-password',hash).tokens,null);
  assert.equal(recoveryRoute('/','#type=recovery&access_token=a&refresh_token=b').tokens.refresh_token,'b');
});

test('recovery code is recognized only on the callback, and a verifier expires without persisting the session',()=>{
  const {recoveryRoute,recoveryStorage,verifierKey,recoveryKey}=load('src/lib/recovery.ts');
  const code=randomUUID();
  assert.equal(recoveryRoute('/reset-password','', '?code='+code).code,code);
  assert.equal(recoveryRoute('/auth','', '?code='+code),null);
  assert.equal(recoveryRoute('/reset-password','#error=expired', '?code='+code).code,null);
  assert.equal(recoveryRoute('/reset-password','', '?code='+code+'&code='+code).code,null);
  assert.equal(recoveryRoute('/reset-password','', '?code=short').code,null);
  const saved=new Map();
  const disk={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};
  const a=recoveryStorage(disk,()=>100);
  a.setItem(verifierKey,'temporary-verifier');
  a.setItem(recoveryKey,'example-session');
  const b=recoveryStorage(disk,()=>101);
  assert.equal(b.getItem(verifierKey),'temporary-verifier');
  assert.equal(b.getItem(recoveryKey),null);
  assert.equal(saved.has(recoveryKey),false);
  assert.equal(recoveryStorage(disk,()=>3600100).getItem(verifierKey),null);
  assert.equal(saved.size,0);
});

test('new canonical file paths are stable, authenticated per request and isolated from legacy and local URLs',async()=>{
  const owner=randomUUID();
  let session={user:{id:owner},access_token:'current'},reads=0,uploaded=0,seen,status=200,size=4;
  const supabase={auth:{getSession:async()=>({data:{session}})},storage:{from(bucket){
    assert.equal(bucket,'study-files');
    return {
      async upload(path,file,options){
        assert.equal(file.type,'audio/webm');assert.equal(options.upsert,false);
        uploaded++;return {error:null};
      },
    };
  }}};
  const api=load('src/lib/attachments.ts',{require:()=>({supabase}),fetch:(url,init)=>{
    reads++;
    seen={url,init};
    return Promise.resolve(new Response('demo',{status,headers:{'Content-Length':String(size)}}));
  }});
  const blob=new Blob(['demo'],{type:'audio/webm;codecs=opus'});
  const ref=await api.uploadAttachment(owner,blob,'.webm');
  assert.ok(ref.startsWith(host+'/storage/v1/object/authenticated/study-files/'+owner+'/'));
  assert.equal(ref.includes('?'),false);
  await assert.rejects(api.uploadAttachment(owner,blob,'html'));
  await assert.rejects(api.uploadAttachment(owner,new Blob([]),'pdf'));
  await assert.rejects(api.uploadAttachment(owner,{size:52428801},'pdf'));
  assert.equal(uploaded,1);
  for(const url of ['blob:local',host+'/storage/v1/object/public/other/old.pdf']){
    assert.equal(await api.attachmentSource(url),url);
  }
  assert.equal(reads,0);
  const request=new AbortController();
  const src=await api.attachmentSource(ref,{signal:request.signal});
  assert.equal(await (await fetch(src)).text(),'demo');
  request.abort();
  await assert.rejects(fetch(src));
  assert.equal(reads,1);
  assert.equal(seen.url,ref);
  assert.equal(seen.init.headers.get('authorization'),'Bearer current');
  assert.equal(seen.init.headers.get('apikey'),'public-key');
  assert.equal(seen.init.headers.has('Range'),false);
  assert.equal(seen.init.cache,'no-store');
  assert.equal(seen.init.credentials,'omit');
  assert.equal(seen.init.redirect,'error');
  assert.equal(seen.init.referrerPolicy,'no-referrer');
  session.access_token='refreshed';
  status=206;
  await api.attachmentFile(ref,{metadata:true});
  assert.equal(seen.init.headers.get('Range'),'bytes=0-524287');
  assert.equal(seen.init.headers.get('Authorization'),'Bearer refreshed');
  await assert.rejects(api.attachmentFile(ref));
  size=7000000;
  status=200;
  await assert.rejects(api.attachmentFile(ref,{metadata:true}));
  await assert.rejects(api.attachmentFile(ref,{thumbnail:true}));
  status=403;
  await assert.rejects(api.attachmentSource(ref));
  assert.equal(reads,6);
  for(const suffix of ['?other=sample','/../other','%2f','#fragment','\n'])
    await assert.rejects(api.attachmentSource(ref+suffix));
  session=null;
  await assert.rejects(api.attachmentSource(ref));
  assert.equal(reads,6);
  for(const url of [ref.replace('example.invalid','example.invalid.other.org'), host+'/storage/v1/object/public/other/old.pdf']){
    await api.fetchAttachment(url);
    assert.equal(seen.url,url);
    assert.equal(seen.init?.headers,undefined);
  }
});

test('legacy reads preserve exact links, enforce live access, and never attach credentials to a public URL',async()=>{
  const url=host+'/storage/v1/object/public/chat-media/old.pdf';
  let reads=0,checks=0,allowed=true;
  const supabase={rpc:async(name,args)=>{
    checks++;
    assert.equal(name,'study_legacy_file_visible');
    assert.equal(args.original,url);
    return {data:allowed,error:null};
  }};
  const api=load('src/lib/attachments.ts',{require:()=>({supabase}),fetch:async(src,init)=>{
    reads++;
    assert.equal(src,url);
    assert.equal(init.headers,undefined);
    assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error');
    return new Response('ok');
  }});
  assert.equal(await api.attachmentSource('blob:local'),'blob:local');
  assert.equal(checks,0);
  assert.equal(await api.attachmentSource(url),url);
  await api.fetchAttachment(url);
  allowed=false;
  await assert.rejects(api.attachmentSource(url));
  await assert.rejects(api.fetchAttachment(url));
  assert.equal(reads,1);
  assert.equal(checks,4);
});

test('private PDF opens directly as data without embedding access tokens in links',async()=>{
  const ref=host+'/storage/v1/object/authenticated/study-files/'+randomUUID()+'/'+randomUUID()+'.pdf';
  const supabase={auth:{getSession:async()=>({data:{session:{access_token:'session'}}})}};
  const api=load('src/lib/attachments.ts',{require:()=>({supabase}),fetch:async()=>new Response('pdf')});
  assert.equal(await (await api.attachmentFile(ref)).text(),'pdf');
  assert.equal(await api.attachmentFile('blob:offline'),'blob:offline');
  const close=new AbortController();
  close.abort();
  await assert.rejects(api.attachmentSource(ref,{signal:close.signal}));
});

test('conversation endpoints bound the actual stream and reject malformed input',async()=>{
  const {readSmallJson}=load('supabase/functions/_shared/requestBody.ts');
  const parse=body=>readSmallJson(new Request(host,{method:'POST',body}),{});
  assert.equal((await parse('{"valid":true}')).value.valid,true);
  assert.equal((await parse('bad')).status,400);
  assert.equal((await parse('😀'.repeat(8200))).status,413);
  const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(32768));c.enqueue(new Uint8Array(1));c.close()}});
  assert.equal((await readSmallJson({headers:new Headers(),body:stream},{})).status,413);
});

test('retired reminders never contact users or load credentials, including scheduled POST',async()=>{
  let handler;
  load('supabase/functions/streak-reminder/index.ts',{Deno:{serve:fn=>{handler=fn}}});
  for(const method of ['GET','POST']){
    const response=await handler(new Request(host,{method,headers:{'x-study-scheduler':'x'.repeat(33)}}));
    assert.equal(response.status,410);
    assert.deepEqual(await response.json(),{disabled:true});
  }
});
