import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import sender,{packet} from '../apple-push/worker.mjs';

const owner=randomUUID(),event=randomUUID(),chat=randomUUID(),binding=randomUUID();
const now=Math.floor(Date.now()/1000);
const row={event,binding,conversation:chat,kind:'call',token:'a'.repeat(64),voip:'b'.repeat(64),
  environment:'sandbox',expires:now+44,direct:true};

test('Only direct voice invitations on enabled installations select the VoIP path',()=>{
  const voice=packet(row,now,true);
  assert.equal(voice.headers['apns-push-type'],'voip');
  assert.equal(voice.headers['apns-priority'],'10');
  assert.equal(voice.headers['apns-expiration'],'0');
  assert.ok(voice.url.endsWith(row.voip));
  assert.deepEqual(JSON.parse(voice.body),{aps:{},kind:'call',event,binding,conversation:chat,expires:now+44,direct:true});
  assert.equal(packet(row,now).headers['apns-push-type'],'alert');
  for(const override of [{kind:'message'},{direct:false},{direct:null},{voip:row.token},{voip:null},{voip:'ab'}]){
    const normal=packet({...row,...override},now,true);
    assert.equal(normal.headers['apns-push-type'],'alert');
    assert.ok(normal.url.endsWith(row.token));
    assert.ok(!JSON.parse(normal.body).direct);
  }
  assert.equal(packet({...row,kind:'ended'},now,true).headers['apns-push-type'],'background');
  assert.equal(packet(row,now+44,true),null);
});

test('A hardware trial can only target one server-selected sandbox registration',async()=>{
  const saved=globalThis.fetch;
  const registration=randomUUID();
  const env={APPLE_KEY_ID:'ABC1234DEF',APPLE_TEAM:'XYZ1234DEF',APPLE_CLAIM:'f'.repeat(64),
    APPLE_BUNDLE:'org.example.studygram',DB_PUBLIC:'mock',CALLKIT:'enabled',
    APPLE_P8:generateKeyPairSync('ec',{namedCurve:'P-256'}).privateKey.export({format:'pem',type:'pkcs8'})};
  const target={...row,registration,expires:Math.floor(Date.now()/1000)+40};
  const scope={APPLE_DELIVERY_SCOPE:'single-device',APPLE_TEST_REGISTRATION:registration};
  const deliver=async config=>{
    const body=JSON.stringify({delivery:randomUUID()});
    const req=new Request('https://test.invalid/deliver',{method:'POST',body,
      headers:{'content-type':'application/json','content-length':String(body.length)}});
    return (await sender.fetch(req,{...env,...config})).status;
  };
  let rows=[],status=200,claims=0;
  const sent=[];
  globalThis.fetch=async(url,init)=>{
    if(url.endsWith('/apple_claim')){claims++;return Response.json(rows);}
    sent.push({url,body:init.body,type:init.headers['apns-push-type']});
    return new Response(null,{status:sent.length===1?status:200});
  };
  try {
    for(const mode of [{},{APPLE_DELIVERY_SCOPE:'single-device'},{...scope,APPLE_TEST_REGISTRATION:'typo'},
      {...scope,APPLE_DELIVERY_SCOPE:'all-eligible'},{...scope,APPLE_DELIVERY_SCOPE:'unknown'}]) {
      assert.equal(await deliver(mode),503);
    }
    assert.equal(claims,0);
    rows=[{...target,environment:'production'},{...target,registration:randomUUID()},row];
    assert.equal(await deliver(scope),204);
    assert.equal(sent.length,0);
    rows=[target,target];
    assert.equal(await deliver(scope),502);
    assert.equal(sent.length,0);
    rows=[{...target,environment:'production'},target,{...target,registration:randomUUID()}];
    status=410;
    assert.equal(await deliver(scope),204);
    assert.deepEqual(sent.map(s=>s.type),['voip','alert']);
    assert(sent.every(s=>s.url.startsWith('https://api.sandbox.push.apple.com/') && !s.body.includes(registration)));
    assert(sent[0].url.endsWith(target.voip) && sent[1].url.endsWith(target.token));
  } finally {globalThis.fetch=saved;}
});

test('A definite token rejection can fall back once, an uncertain failure never double rings',async()=>{
  const saved=globalThis.fetch;
  const env={APPLE_DELIVERY_SCOPE:'all-eligible',APPLE_KEY_ID:'ABC1234DEF',APPLE_TEAM:'XYZ1234DEF',APPLE_CLAIM:'d'.repeat(64),
    APPLE_BUNDLE:'org.example.studygram',DB_PUBLIC:'mock',CALLKIT:'enabled',
    APPLE_P8:generateKeyPairSync('ec',{namedCurve:'P-256'}).privateKey.export({format:'pem',type:'pkcs8'})};
  try {
    for(const code of [200,400,410,403,429,500,'timeout']){
      const topics=[];
      globalThis.fetch=async(url,options)=>{
        if(url.endsWith('apple_claim'))return Response.json([row]);
        topics.push(options.headers['apns-topic']);
        if(code==='timeout')throw Error('Network interruption');
        return new Response(null,{status:topics.length===1?code:200});
      };
      const body=JSON.stringify({delivery:randomUUID()});
      const request=new Request('https://test.invalid/deliver',{method:'POST',body,
        headers:{'content-type':'application/json','content-length':String(body.length)}});
      const response=await sender.fetch(request,env);
      assert.equal(response.status,[200,400,410].includes(code)?204:502);
      assert.deepEqual(topics,[400,410].includes(code)?['org.example.studygram.voip','org.example.studygram']:['org.example.studygram.voip']);
    }
  } finally {globalThis.fetch=saved;}
});

const code=ts.transpileModule(readFileSync('src/lib/appleCalls.ts','utf8'),{compilerOptions:{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022
}}).outputText;
function simulate({active=false,allowed=true,room='direct',valid=true,permit=true,
                   visible=true,callFields={},onPermit=()=>{}}={}){
  const api={},log=[];
  const db={from:t=>({select(){return this;},eq(){return this;},maybeSingle(){return {data:{type:room}};},
    update(){log.push('end:'+t);return this;},neq(){return this;}})};
  const plugins={
    './applePush':{apple:{system:async input=>{log.push(input.op);onPermit();return {ok:permit};}},
      appleDestination:async()=>allowed && room==='direct'?{chat,call:{id:event,call_type:'voice',conversation_id:chat,started_at:new Date().toISOString(),...callFields}}:null},
    '@/integrations/supabase/client':{supabase:db},'./callActivity':{hasActiveCall:()=>active}
  };
  vm.runInNewContext(code,{exports:api,require:name=>plugins[name],document:{visibilityState:visible?'visible':'hidden'},window:{dispatchEvent:e=>log.push(e.detail.action)},
    CustomEvent:class {constructor(_,options){this.detail=options.detail;}}});
  return {log,recover:(action='recover',current=()=>valid)=>api.recoverAppleInvitation({action,event,owner,chat},current),
    act:action=>api.handleAppleAction({action,event,owner,chat},()=>valid,(c,id)=>{
    assert.equal(id,event);assert.equal(c,chat);log.push('join call');},()=>{})};
}
test('Answer validates before activating audio and requires a second native permit to join',async()=>{
  const ok=simulate();
  await ok.act('ring');assert.deepEqual(ok.log,[]);
  await ok.act('validate');assert.deepEqual(ok.log,['ready']);
  await ok.act('join');assert.deepEqual(ok.log,['ready','permit','join call']);
  for(const options of [{active:true},{allowed:false},{room:'group'},{room:'channel'},{valid:false},{permit:false}]){
    const attempt=simulate(options);await attempt.act('join');
    assert(!attempt.log.includes('join call'));
  }
});
test('Cancellation stops locally, only explicit hang-up can end the exact private call',async()=>{
  const ok=simulate();
  for(const action of ['mute','unmute','interrupt','cancel','end'])await ok.act(action);
  assert.deepEqual(ok.log,['mute','unmute','interrupt','cancel','end','end:calls']);
  const room=simulate({room:'channel'});await room.act('end');assert.deepEqual(room.log,['end']);
  const changed=simulate({valid:false});await changed.act('end');assert.deepEqual(changed.log,[]);
});

test('System timeout recovers a quiet foreground prompt without accepting or ending a call',async()=>{
  const ok=simulate();
  const restored=await ok.recover();
  assert.equal(restored?.id,event);
  assert.equal(restored?.quiet,true);
  assert.deepEqual(ok.log,['recover']);
  for(const action of ['ring','cancel','end','join','mute','validate']){
    const no=simulate();
    assert.equal(await no.recover(action),null);
    assert.deepEqual(no.log,[]);
  }
});
test('System timeout cannot restore expired, unrelated or inaccessible calls',async()=>{
  for(const options of [{allowed:false},{valid:false},{visible:false},{active:true},{permit:false},
    {room:'channel'},{room:'group'},{callFields:{id:randomUUID()}},{callFields:{conversation_id:randomUUID()}},
    {callFields:{call_type:'video'}},{callFields:{started_at:'bad'}},
    {callFields:{started_at:new Date(Date.now()-46000).toISOString()}},
    {callFields:{started_at:new Date(Date.now()+20000).toISOString()}}]){
    const attempt=simulate(options);
    assert.equal(await attempt.recover(),null);
    assert(attempt.log.every(op=>op==='recover'));
  }
});
test('A cancellation arriving while the native permission check is pending wins',async()=>{
  let current=true;
  const attempt=simulate({onPermit(){current=false;}});
  assert.equal(await attempt.recover('recover',()=>current),null);
  assert.deepEqual(attempt.log,['recover']);
});
