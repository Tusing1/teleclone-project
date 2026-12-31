import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID,verify} from 'node:crypto';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
import {association,hosts} from '../scripts/apple-links.mjs';
import handler,{packet} from '../apple-push/worker.mjs';

const now=Math.floor(Date.now()/1000);
const row={kind:'message',token:'ba'.repeat(32),binding:randomUUID(),conversation:randomUUID(),
  event:randomUUID(),environment:'sandbox',expires:now+40};
test('Apple alerts use generic text and suppress expired or malformed requests',()=>{
  const message=packet({...row,name:'PRIVATE',text:'PRIVATE'},now);
  assert.match(message.url,/^https:\/\/api\.sandbox\.push\.apple\.com\//);
  assert.doesNotMatch(message.body,/PRIVATE|token|account|installation/);
  assert.equal(JSON.parse(message.body).aps.sound,'sg_message.wav');
  const call=packet({...row,kind:'call',environment:'production'},now);
  assert.equal(call.headers['apns-expiration'],'0');
  assert.equal(JSON.parse(call.body).aps.category,'SG_CALL');
  assert.equal(JSON.parse(call.body).aps.sound,'sg_call.wav');
  assert.match(call.url,/^https:\/\/api\.push\.apple\.com\//);
  const ended=packet({...row,kind:'ended'},now);
  assert.deepEqual(JSON.parse(ended.body).aps,{'content-available':1});
  assert.equal(ended.headers['apns-priority'],'5');
  assert.equal(ended.headers['apns-collapse-id'],call.headers['apns-collapse-id']);
  for(const invalid of [{kind:'answer'},{expires:now},{token:'abc'},{binding:0},{environment:'test'},
    {conversation:[]},{kind:'call',expires:now+200}]) assert.equal(packet({...row,...invalid},now),null);
});
test('Only a claimed ticket reaches the mocked APNs transport with a valid provider signature',async()=>{
  const {publicKey,privateKey}=generateKeyPairSync('ec',{namedCurve:'P-256'});
  const env={APPLE_DELIVERY_SCOPE:'all-eligible',APPLE_KEY_ID:'ABC1234DEF',APPLE_TEAM:'XYZ1234DEF',APPLE_CLAIM:'b'.repeat(64),
    APPLE_BUNDLE:'org.example.studygram',DB_PUBLIC:'test',APPLE_P8:privateKey.export({format:'pem',type:'pkcs8'})};
  const delivery=randomUUID();
  function request(data){
    const body=JSON.stringify(data);
    return new Request('https://sender.invalid/deliver',{method:'POST',body,
      headers:{'content-type':'application/json','content-length':String(body.length)}});
  }
  const original=globalThis.fetch;
  const sent=[];
  globalThis.fetch=async(url,init)=>{
    sent.push({url,init});
    if(url.endsWith('/apple_claim'))return Response.json(sent.length===1?[row]:[]);
    return new Response(null,{status:200});
  };
  try {
    assert.equal((await handler.fetch(request({delivery,token:row.token}),env)).status,400);
    assert.equal((await handler.fetch(request({delivery}),{})).status,503);
    assert.equal(sent.length,0);
    assert.equal((await handler.fetch(request({delivery}),env)).status,204);
    assert.equal(sent.length,2);
    const {authorization,...headers}=sent[1].init.headers;
    assert.equal(headers['apns-topic'],env.APPLE_BUNDLE);
    const [head,body,sig]=authorization.slice(7).split('.');
    assert.equal(verify('sha256',Buffer.from(head+'.'+body),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(sig,'base64url')),true);
    assert.equal((await handler.fetch(request({delivery}),env)).status,204);
    assert.equal(sent.length,3);
  } finally { globalThis.fetch=original; }
});
test('Universal links require an assigned prefix and cover invitations only',()=>{
  assert.throws(()=>association('','com.studygram.app'));
  const {appIDs,components}=association('ABCD123456','org.example.studygram').applinks.details[0];
  assert.deepEqual(appIDs,['ABCD123456.org.example.studygram']);
  assert.deepEqual(components.map(c=>c['/']),['/p','/q','/i','/profile','/quiz','/invite/*']);
  const xml=readFileSync('ios/App/App/StudyGram.entitlements','utf8');
  for(const hostname of hosts)assert.ok(xml.includes('applinks:'+hostname+'<'));
});

function client({owner,allowed=true,configured=true,live=true,member=true,kind='direct',age=0}={}){
  const calls=[];
  const device={
    status:async()=>({owner,allowed,configured,binding:row.binding,installation:'private'}),
    disable:async()=>calls.push('disable'),enroll:async()=>{calls.push('enroll');return {};},
    activate:async()=>calls.push('activate')
  };
  const db={
    rpc:name=>({abortSignal:async()=>{calls.push(name);return {};}}),
    from:table=>({select(){return this;},eq(){return this;},async maybeSingle(){
      if(table==='conversation_participants')return {data:member?{}:null};
      if(table==='conversations')return {data:{type:kind}};
      if(table==='calls')return {data:live?{id:row.event,call_type:'voice',started_at:new Date(Date.now()-age).toISOString(),started_by:'caller'}:null};
      return {data:null};
    }})
  };
  const api={};
  const code=ts.transpileModule(readFileSync('src/lib/applePush.ts','utf8'),{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022
  }}).outputText;
  vm.runInNewContext(code,{exports:api,crypto,AbortSignal,require:name=>name==='@capacitor/core'?{registerPlugin:()=>device}:{supabase:db}});
  return {...api,calls};
}
test('No Apple enrollment on preview builds, silent opt-in or account changes',async()=>{
  const preview=client({configured:false});
  await assert.rejects(preview.appleAlerts('demo','enable'));
  assert.deepEqual(preview.calls,[]);
  const fresh=client();
  await fresh.appleAlerts('demo','refresh');
  assert.deepEqual(fresh.calls,[]);
  await fresh.appleAlerts('demo','enable');
  assert.deepEqual(fresh.calls,['enroll','apple_register','activate']);
  const moved=client({owner:'other'});
  await moved.appleAlerts('demo','refresh');
  assert.deepEqual(moved.calls,['disable']);
  const disabled=client({owner:'demo',allowed:false});
  await disabled.appleAlerts('demo','refresh');
  assert.deepEqual(disabled.calls,['disable','apple_disable']);
});
test('Only an active recent private call offers an answer and an alert never auto-joins',async()=>{
  const notice={chat:row.conversation,call:row.event};
  await assert.rejects(client({member:false}).appleDestination('demo',notice));
  for(const opts of [{live:false},{age:49000},{kind:'channel'},{kind:'group'}]){
    const target=await client(opts).appleDestination('demo',notice);
    assert.equal(target.call,undefined);
    assert.equal(target.autoJoin,undefined);
  }
  const target=await client().appleDestination('demo',notice);
  assert.equal(target.call.id,row.event);
  assert.equal(target.autoJoin,undefined);
});
