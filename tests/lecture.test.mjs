import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { Lecture } from '../lecture/worker.mjs';

const room=crypto.randomUUID(), teacher={id:crypto.randomUUID(),host:true,name:'@teacher'};
const student=()=>({id:crypto.randomUUID(),host:false,name:'@student'});
const audio=type=>({type,sdp:'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'});
function pilot(){
  const store=new Map(), sent=[];
  const ctx={storage:{
    put:(k,v)=>store.set(k,structuredClone(v)),get:k=>structuredClone(store.get(k)),delete:k=>store.delete(k),
    list:({prefix})=>new Map([...store].filter(([key])=>key.startsWith(prefix)).map(([key,v])=>[key,structuredClone(v)])),
    setAlarm:time=>store.set('alarm',time)
  }};
  const service=new Lecture(ctx,{});
  service.rtc=async(path,body,method)=>{
    sent.push({path,body,method});
    if(path==='new') return {sessionId:'private-'+crypto.randomUUID()};
    if(path.endsWith('tracks/new')) return {sessionDescription:audio(body.tracks[0].location==='local'?'answer':'offer'),tracks:[{mid:'0'}]};
    return {};
  };
  const act=(actor,action,seat,extra={})=>service.execute(actor,{room,action,seat,...extra});
  const start=async()=>{
    const {seat}=await act(teacher,'start');
    await act(teacher,'publish',seat,{mid:'0',description:audio('offer')});
    return seat;
  };
  return {service,act,sent,start,store};
}
test('off by default, excludes untrusted origins and members without a valid account', async()=>{
  const send=(origin,env)=>worker.fetch(new Request('https://pilot.invalid/lecture',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({room,action:'start'})}),env);
  assert.equal((await send('https://elsewhere.invalid',{})).status,403);
  assert.equal((await send('https://localhost',{})).status,503);
  assert.equal((await send('capacitor://localhost',{})).status,503);
  assert.equal((await send('capacitor://elsewhere.invalid',{})).status,403);
  assert.equal((await send('https://localhost',{HOST_ID:teacher.id,PUBLIC_KEY:'d',SFU_ID:'a',SFU_SECRET:'b',CAMPUS:{limit:()=>({success:true})},ACCESS:{limit:()=>({success:true})}})).status,401);
});
test('permission, seat isolation, invite consent, questions, revocation and silent teardown', async()=>{
  const {act,sent,start,store}=pilot();
  const a=student(),b=student(),c=student();
  await assert.rejects(act(a,'start'),/Access denied/);
  const host=await start();
  const join=await act(a,'join'), seat=join.seat;
  assert.equal(join.people[1].invited,false);
  assert.ok(!JSON.stringify(join).includes(teacher.id));
  await assert.rejects(act(a,'sync',seat,{room:crypto.randomUUID()}),/ended/);
  await assert.rejects(act(b,'sync',seat),/expired/);
  await assert.rejects(act(a,'invite',seat,{target:seat}),/Access/);
  await assert.rejects(act(a,'publish',seat,{mid:'0',description:audio('offer')}),/Access/);
  await assert.rejects(act(a,'listen',seat,{target:crypto.randomUUID()}),/Access/);
  const remote=await act(a,'listen',seat,{target:host});
  assert.equal(remote.media.description.type,'offer');
  assert.ok(!JSON.stringify(remote).includes('private-'));
  await assert.rejects(act(teacher,'answer',host,{target:remote.media.id,description:audio('answer')}),/Access/);
  await act(a,'answer',seat,{target:remote.media.id,description:audio('answer')});
  assert.equal(sent.at(-1).method,'PUT');
  const q=await act(a,'ask',seat,{text:'Page number?'});
  assert.equal(q.questions[0].text,'Page number?');
  await assert.rejects(act(a,'ask',seat,{text:'Duplicate'}),/Wait/);
  await act(teacher,'remove',host,{target:q.questions[0].id});
  const invite=await act(teacher,'invite',host,{target:seat});
  assert.equal(invite.questions.length,0);
  assert.ok(!invite.people[1].track);
  const other=await act(b,'join'), third=await act(c,'join');
  await act(teacher,'invite',host,{target:other.seat});
  await assert.rejects(act(teacher,'invite',host,{target:third.seat}),/Two guests/);
  await assert.rejects(act(a,'publish',seat,{mid:'0',description:{type:'offer',sdp:'m=audio 1\r\nm=video 2'}}),/Audio only/);
  await act(a,'publish',seat,{mid:'0',description:audio('offer')});
  await act(b,'listen',other.seat,{target:seat});
  await act(teacher,'demote',host,{target:seat});
  assert.equal(sent.filter(x=>x.path.endsWith('/close')).length,2);
  await assert.rejects(act(a,'publish',seat,{mid:'0',description:audio('offer')}),/Access/);
  await act(teacher,'leave',host);
  assert.equal(store.has('room'),false);
  assert.equal(sent.filter(x=>x.path.endsWith('/close')).length,4);
  await assert.rejects(act(a,'sync',seat),/ended/);
});
test('cap seats, close on host timeout, retry failed closes and enforce daily limits',async()=>{
  const {act,store,service,start}=pilot();
  await start();
  for(let i=0;i<11;i++) await act(student(),'join');
  await assert.rejects(act(student(),'join'),/full/);
  const routine=service.rtc;
  service.rtc=async()=>{throw Error('offline')};
  const owner=store.get('room').teacher;
  store.get('seat:'+owner+':'+owner).person.last=1;
  service.room=undefined;
  await service.alarm();
  assert.ok(!store.has('room'));
  assert.equal(store.get('retry').length,1);
  service.rtc=routine;
  await service.alarm();
  assert.equal(store.get('retry').length,0);
  for(let i=0;i<3;i++){await start();store.get('room').until=1;service.room=undefined;await service.alarm();}
  await assert.rejects(start(),/Daily/);
});
test('auth verifies the caller via Supabase and rejects a missing membership before room access',async t=>{
  const env={HOST_ID:teacher.id,PUBLIC_KEY:'example',SFU_ID:'a',SFU_SECRET:'private',CAMPUS:{limit:()=>({success:true})},ACCESS:{limit:()=>({success:true})}};
  const fetch=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(new URL(url).hostname,'plhzfgfrlxywxaccewyh.supabase.co');
    assert.equal(options.headers.apikey,'example');
    assert.equal(options.redirect,'manual');
    return Response.json(url.endsWith('/user') ? {id:teacher.id} : url.includes('/conversations?') ? [{type:'channel'}] : []);
  });
  const response=await worker.fetch(new Request('https://pilot.invalid/lecture',{method:'POST',headers:{origin:'https://localhost','Content-Type':'application/json',Authorization:'Bearer '+'a'.repeat(60)},body:JSON.stringify({room,action:'start'})}),env);
  assert.equal(response.status,403);
  assert.equal(fetch.mock.calls.length,2);
  assert.match(fetch.mock.calls[1].arguments[0],/conversations!inner\(type\)/);
});

test('a paused subscription cannot block joins or survive the teacher ending the room',async()=>{
  const {start,service,act,store,sent}=pilot();
  const host=await start(), a=student(), {seat}=await act(a,'join');
  const slow=Promise.withResolvers(), entered=Promise.withResolvers(), rtc=service.rtc;
  service.rtc=async(path,...args)=>{
    if(path.endsWith('/tracks/new')){ entered.resolve(); await slow.promise; }
    return rtc(path,...args);
  };
  const waiting=act(a,'listen',seat,{target:host});
  await entered.promise;
  await assert.rejects(act(a,'listen',seat,{target:host}),/connecting/);
  await act(student(),'join');
  await act(teacher,'leave',host);
  slow.resolve();
  await assert.rejects(waiting,{status:410});
  await service.alarm();
  assert.equal(store.get('retry').length,0);
  assert.equal(sent.filter(x=>x.path.endsWith('/close')).length,2);
  assert.equal([...store.keys()].filter(k=>k.startsWith('seat:')).length,0);
});

test('demoting and reinviting someone invalidates their old in-flight mic offer',async()=>{
  const {start,service,act}=pilot();
  const host=await start(), a=student(), {seat}=await act(a,'join');
  await act(teacher,'invite',host,{target:seat});
  const paused=Promise.withResolvers(), entered=Promise.withResolvers(), rtc=service.rtc;
  service.rtc=async(path,...args)=>{
    if(path.endsWith('/tracks/new')){entered.resolve();await paused.promise;}
    return rtc(path,...args);
  };
  const waiting=act(a,'publish',seat,{mid:'0',description:audio('offer')});
  await entered.promise;
  await act(teacher,'demote',host,{target:seat});
  await act(teacher,'invite',host,{target:seat});
  paused.resolve();
  await assert.rejects(waiting,{status:409});
  const state=await act(a,'sync',seat,{version:2});
  assert.ok(!state.people.find(p=>p.seat===seat).track);
  assert.equal((await act(a,'sync',seat,{version:2,known:state.revision})).unchanged,true);
  const change=await act(a,'publish',seat,{mid:'0',description:audio('offer')});
  assert.notEqual(change.revision,state.revision);
  assert.equal((await act(a,'sync',seat,{known:change.revision})).people.length,2);
});

test('older pilot storage reopens with its existing seats and publication',async()=>{
  const {start,act,store,service}=pilot();
  const host=await start(), a=student(), {seat}=await act(a,'join');
  const legacy=structuredClone(service.room);
  delete legacy.revision;
  store.clear();
  store.set('room',legacy);
  const resumed=new Lecture({storage:service.store},{});
  const state=await resumed.execute(a,{room,action:'sync',seat});
  assert.equal(state.teacher,host);
  assert.equal(state.people[0].track,legacy.links[0].id);
  assert.equal(store.get('room').people,undefined);
  assert.equal((await resumed.execute(a,{room,action:'sync',seat,version:2,known:state.revision})).unchanged,true);
});

test('a shared address does not bypass account or token throttling',async t=>{
  let deny='user:';
  const env={HOST_ID:teacher.id,PUBLIC_KEY:'test',SFU_ID:'a',SFU_SECRET:'b',CAMPUS:{limit:()=>({success:true})},
    ACCESS:{limit:({key})=>{assert.ok(!key.includes('bearer-value'));return {success:!key.startsWith(deny)};}}};
  const remote=t.mock.method(globalThis,'fetch',async()=>Response.json({id:teacher.id}));
  const attempt=()=>worker.fetch(new Request('https://pilot.invalid/lecture',{method:'POST',
    headers:{origin:'https://localhost','Content-Type':'application/json',Authorization:'Bearer '+'bearer-value'.repeat(6)},
    body:JSON.stringify({room,action:'status'})}),env);
  assert.equal((await attempt()).status,429);
  deny='token:';
  assert.equal((await attempt()).status,429);
  assert.equal(remote.mock.calls.length,1);
});

test('a waiting listener gets only a refresh hint, never a stale permission to read a new question',async()=>{
  const {start,service,act}=pilot();
  const host=await start(),a=student(),state=await act(a,'join');
  const watching=act(a,'sync',state.seat,{version:2,known:state.revision,wait:true});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(service.observers.size,1);
  await act(teacher,'ask',host,{text:'Question'});
  assert.deepEqual(await watching,{refresh:true});
  assert.equal(service.observers.size,0);
  const current=await act(a,'sync',state.seat,{version:2,known:state.revision});
  assert.equal(current.questions.length,1);
  const end=act(a,'sync',state.seat,{version:2,known:current.revision,wait:true});
  await new Promise(resolve=>setImmediate(resolve));
  await act(teacher,'leave',host);
  assert.deepEqual(await end,{refresh:true});
  await assert.rejects(act(a,'sync',state.seat),{status:410});
  assert.equal(service.observers.size,0);
});

test('new arrivals leave headroom for answers, with FIFO within each queue and a fixed combined bound',async()=>{
  const room=new Lecture({storage:{}},{});
  let done;
  const pending=new Promise(resolve=>{done=resolve});
  const started=[];
  const block=(label,answer=false)=>room.media(async()=>{started.push(label);await pending;},answer);
  const offers=Array.from({length:14},(_,i)=>block('offer'+i));
  await Promise.resolve();
  assert.equal(room.mediaSlots,12);
  assert.equal(room.waiters.length,2);
  const answers=Array.from({length:14},(_,i)=>block('answer'+i,true));
  await Promise.resolve();
  assert.equal(room.mediaSlots,24);
  assert.equal(room.answers.length,2);
  assert.equal(started[12],'answer0');
  done();
  await Promise.all([...offers,...answers]);
  assert.deepEqual(started.slice(24),['answer12','answer13','offer12','offer13']);
  assert.equal(room.mediaSlots,0);
  assert.equal(room.starting,0);
});
test('a saturated start queue admits ready answers and failed work releases its slot',async()=>{
  const room=new Lecture({storage:{}},{});
  let finish;
  const work=new Promise(resolve=>{finish=resolve});
  const all=Array.from({length:332},(_,i)=>room.media(async()=>{
    await work;
    if(i===0)throw Error('simulated network failure');
  }));
  assert.equal(room.waiters.length,320);
  await assert.rejects(room.media(()=>{}),{status:429});
  assert.equal(await room.media(()=>42,true),42);
  const blocked=Array.from({length:12},()=>room.media(()=>work,true));
  await assert.rejects(room.media(()=>{},true),{status:429});
  finish();
  const results=await Promise.allSettled([...all,...blocked]);
  assert.equal(results.filter(r=>r.status==='rejected').length,1);
  assert.equal(room.starting+room.mediaSlots+room.waiters.length+room.answers.length,0);
});
test('an expired cleanup is terminal but expired setup and failed cleanup still report errors',async()=>{
  const room=new Lecture({storage:{}},{SFU_ID:'fake',SFU_SECRET:'fake'});
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>new Response(null,{status:410});
    assert.deepEqual(await room.rtc('test/tracks/close',{},'PUT'),{});
    await assert.rejects(room.rtc('test/renegotiate',{},'PUT'),{status:502});
    globalThis.fetch=async()=>new Response(null,{status:503});
    await assert.rejects(room.rtc('test/tracks/close',{},'PUT'),{status:502});
  }finally{globalThis.fetch=original;}
});
