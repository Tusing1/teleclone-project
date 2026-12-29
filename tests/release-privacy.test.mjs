import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { randomUUID } from 'node:crypto';

const host='https://example.invalid';
function load(file, context = {}) {
  const source=readFileSync(new URL('../'+file,import.meta.url),'utf8').replaceAll('import.meta.env.VITE_SUPABASE_URL',JSON.stringify(host));
  const module={exports:{}};
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{
    module,exports:module.exports,Response,TextDecoder,URL,URLSearchParams,crypto:{randomUUID},...context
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

test('new canonical file paths are stable, signed on demand and isolated from legacy and local URLs',async()=>{
  const owner=randomUUID();
  let session={user:{id:owner}},signs=0,uploaded=0,seen;
  const supabase={auth:{getSession:async()=>({data:{session}})},storage:{from(bucket){
    assert.equal(bucket,'study-files');
    return {
      async upload(path,file,options){
        assert.equal(file.type,'audio/webm');assert.equal(options.upsert,false);
        uploaded++;return {error:null};
      },
      async createSignedUrl(path,ttl){
        assert.equal(ttl,1800);
        signs++;
        return {data:{signedUrl:host+'/storage/v1/object/sign/'+path+'?token=sample'}};
      }
    };
  }}};
  const api=load('src/lib/attachments.ts',{require:()=>({supabase}),fetch:(url,init)=>{seen={url,init};return Promise.resolve(new Response())}});
  const blob=new Blob(['demo'],{type:'audio/webm;codecs=opus'});
  const ref=await api.uploadAttachment(owner,blob,'.webm');
  assert.ok(ref.startsWith(host+'/storage/v1/object/authenticated/study-files/'+owner+'/'));
  assert.equal(ref.includes('?'),false);
  await assert.rejects(api.uploadAttachment(owner,blob,'html'));
  await assert.rejects(api.uploadAttachment(owner,new Blob([]),'pdf'));
  await assert.rejects(api.uploadAttachment(owner,{size:52428801},'pdf'));
  assert.equal(uploaded,1);
  for(const url of ['blob:local',host+'/storage/v1/object/public/chat-media/old.pdf']){
    assert.equal(await api.attachmentSource(url),url);
  }
  assert.equal(signs,0);
  await Promise.all([api.attachmentSource(ref),api.attachmentSource(ref)]);
  assert.equal(signs,1);
  await api.fetchAttachment(ref);
  assert.equal(signs,2);
  assert.equal(seen.init.cache,'no-store');
  assert.equal(seen.init.credentials,'omit');
  assert.equal(seen.init.redirect,'error');
  assert.match(seen.url,/token=sample/);
  session=null;
  await assert.rejects(api.attachmentSource(ref));
  await assert.rejects(api.attachmentSource(ref+'?other=sample'));
  assert.equal(signs,2);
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

test('streak broadcasts fail closed before database access when not called by a configured scheduler',async()=>{
  let handler,secret;
  load('supabase/functions/streak-reminder/index.ts',{require:()=>({serve:fn=>{handler=fn},createClient:()=>assert.fail('unexpected database access')}),Deno:{env:{get:()=>secret}}});
  const call=(method,token)=>handler(new Request(host,{method,headers:{'x-study-scheduler':token}}));
  assert.equal((await call('POST','')).status,403);
  secret='x'.repeat(33);
  assert.equal((await call('GET',secret)).status,403);
  assert.equal((await call('POST','invalid')).status,403);
});
