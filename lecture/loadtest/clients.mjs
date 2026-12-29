// Run from the repo root with node lecture/loadtest/clients.mjs. No live network.
// Exercise the actual LectureSession and Worker controller. The only scaled
// override is the server-side test seat cap. WebRTC transport runs separately.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { setTimeout as sleep } from 'node:timers/promises';
import ts from 'typescript';
import worker, { Lecture } from '../worker.mjs';

const script = new vm.Script(ts.transpileModule(readFileSync(new URL('../../src/lib/lecture.ts',import.meta.url),'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText);
const delay=Number(process.env.SFU_DELAY_MS ?? 12);
const recovery = process.env.RECOVERY==='1';
async function waitForRepair(test) {
  const until=performance.now()+12000;
  while(!test() && performance.now()<until)await sleep(25);
  assert.ok(test(),'audio repair timed out');
}
const heartbeatRounds=Number(process.env.SYNC_ROUNDS ?? 10);
const desc=type=>({type,sdp:'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'});
const pct=values=>Math.round(values.slice().sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1]);
const costs=readFileSync(new URL('../wrangler.toml',import.meta.url),'utf8');
function limiter(name) {
  const config=costs.split('name = "'+name+'"')[1];
  const cap=Number(config.match(/limit = (\d+)/)[1]);
  const counts=new Map();
  return {limit:({key})=>{
    const count=(counts.get(key)??0)+1;
    counts.set(key,count);
    return {success:count<=cap};
  }};
}
async function trial(size,shared) {
  const room=crypto.randomUUID(), teacher=crypto.randomUUID();
  const stats={students:size,network:shared?'shared':'separate',delayMs:delay,peakRTC:0,requests:0,
    throttled:0,authCalls:0,bytes:0,writtenBytes:0,publications:0,listens:0,answers:0,closed:0};
  const answerTimes=[];
  const db=new Map(),users=new Map(), pending=new Set(),streams=new Set(),deadlines=[];
  let active=0,service;
  const ctx={storage:{
    get:k=>structuredClone(db.get(k)),
    put:(k,v)=>{ stats.writtenBytes+=Buffer.byteLength(JSON.stringify(v)); db.set(k,structuredClone(v)); },
    delete:k=>db.delete(k),
    list:({prefix})=>new Map([...db].filter(([k])=>k.startsWith(prefix)).map(([k,v])=>[k,structuredClone(v)])),
    setAlarm() {},
  }};
  const env={HOST_ID:teacher,PUBLIC_KEY:'fake',SFU_ID:'fake',SFU_SECRET:'fake',ACCESS:limiter('ACCESS'),CAMPUS:limiter('CAMPUS'),
    PILOT:{idFromName:x=>x,get:()=>({fetch:(...args)=>service.fetch(new Request(...args))})}};
  class TestRoom extends Lecture {
    get limit() {return size+1;}
    async rtc(path,body) {
      stats.peakRTC=Math.max(stats.peakRTC,++active);
      try {
        if(delay)await sleep(delay);
        if(path==='new')return {sessionId:crypto.randomUUID()};
        const id=path.split('/')[0];
        if(path.endsWith('/tracks/new')){
          const local=body.tracks[0].location==='local';
          if(local)stats.publications++;
          else {stats.listens++;assert.ok(streams.has(body.tracks[0].sessionId));}
          streams.add(id);
          return {sessionDescription:desc(local?'answer':'offer'),tracks:[{mid:'0'}]};
        }
        if (path.endsWith('/renegotiate')){assert.ok(streams.has(id));stats.answers++;return {};}
        assert.ok(path.endsWith('/close'));
        assert.ok(streams.delete(id),'double close');
        stats.closed++;
        return {};
      } finally {active--;}
    }
  }
  service=new TestRoom(ctx,env);
  globalThis.fetch=async(url,opts)=>{
    stats.authCalls++;
    const parsed=new URL(url);
    assert.equal(parsed.hostname,'plhzfgfrlxywxaccewyh.supabase.co');
    assert.equal(opts.headers.apikey,'fake');
    const user=users.get(opts.headers.authorization);
    assert.ok(user);
    if(parsed.pathname==='/auth/v1/user')return Response.json({id:user.id});
    if(parsed.pathname.endsWith('/conversations'))return Response.json([{type:'channel'}]);
    if(parsed.pathname.endsWith('/study_directory'))return Response.json([{username:user.name}]);
    assert.ok(parsed.pathname.endsWith('/conversation_participants'));
    assert.equal(parsed.searchParams.get('user_id'),'eq.'+user.id);
    assert.equal(parsed.searchParams.get('conversation_id'),'eq.'+room);
    return Response.json([{role:user.id===teacher?'admin':'member',conversations:{type:'channel'}}]);
  };
  function device(index) {
    const id=index?crypto.randomUUID():teacher;
    const token='offline-simulation-'+id;
    const log={captures:0,stops:0,warning:[],ended:false,peers:0,playing:false};
    users.set('Bearer '+token,{id,name:'test'+index});
    const ip=shared?'192.0.2.1':'198.18.'+Math.floor(index/250)+'.'+(index%250+1);
    let dropReply=recovery && index>0 && index%10===0;
    const localFetch=async(url,req)=>{
      assert.equal(url,'https://studygram-lectures.juliustusing1.workers.dev/lecture');
      stats.requests++;
      const start=performance.now();
      const response=await worker.fetch(new Request('https://offline.invalid/lecture',{
        method:'POST',body:req.body,headers:{...req.headers,Origin:'https://localhost','CF-Connecting-IP':ip}
      }),env);
      const raw=await response.text();
      if(dropReply && response.ok && JSON.parse(req.body).action==='answer'){
        dropReply=false;
        log.dropped=true;
        throw new TypeError('Simulated loss after the answer was accepted');
      }
      if(response.status===429)stats.throttled++;
      stats.bytes+=Buffer.byteLength(raw);
      const ms=performance.now()-start;
      deadlines.push(ms);
      if(response.ok && JSON.parse(req.body).action==='answer')answerTimes.push(ms);
      assert.ok(ms<(JSON.parse(req.body).wait?32000:18000),'Client timeout');
      return new Response(raw,{status:response.status});
    };
    const imports={
      '@/integrations/supabase/client':{supabase:{auth:{getSession:()=>({data:{session:{user:{id},access_token:token}}})}}},
      './android':{android:true,device:{audio:async({active})=>{log.playing=active;}}},
      './callActivity':{hasActiveCall:()=>false,holdCallActivity:()=>()=>{}}
    };
    class Peer {
      constructor(){log.peers++;this.iceGatheringState='complete'}
      addTransceiver(){return {mid:'0'}}
      async setLocalDescription(d){this.localDescription={toJSON:()=>d}}
      async setRemoteDescription(d){if(d.type==='offer')this.ontrack({track:{kind:'audio'}})}
      createOffer(){return desc('offer')}
      createAnswer(){return desc('answer')}
      close(){log.peers--}
    }
    const api={};
    script.runInNewContext({exports:api,require:k=>imports[k],setTimeout,clearTimeout,AbortController,AbortSignal,
      setInterval:()=>1,clearInterval(){},RTCPeerConnection:Peer,MediaStream:class{},
      navigator:{mediaDevices:{getUserMedia:async()=>{log.captures++;return{getAudioTracks:()=>[{enabled:true,stop:()=>log.stops++}]}}}},
      fetch:(url,req)=>{
        const p=localFetch(url,req);
        pending.add(p);p.then(()=>pending.delete(p),()=>pending.delete(p));return p;
      }});
    const app=new api.LectureSession(id,room,state=>log.state=state,()=>{log.ended=true},m=>log.warning.push(m));
    return {app,log,status:()=>api.checkLecture(id,room)};
  }
  const host=device(0);
  await host.app.enter(true);
  assert.equal(host.log.state?.microphone,true);
  const students=Array.from({length:size},(_,i)=>device(i+1));
  const audience=[host,...students];
  const sync=async()=>{await Promise.all(audience.map(d=>d.app.action('sync')));};
  const joins=await Promise.all(students.map(async d=>{
    const start=performance.now();
    assert.equal((await d.status()).live,true);
    await d.app.enter(false);
    if(d.log.dropped)await waitForRepair(()=>d.log.state?.streams.size===1 && !d.app.repairTimer);
    assert.equal(d.log.state?.streams.size,1,'failed to receive teacher');
    assert.equal(d.log.captures,0);
    return performance.now()-start;
  }));
  const syncStart=performance.now();
  await Promise.all(students.map(d=>d.app.action('sync')));
  stats.firstSyncMs=Math.round(performance.now()-syncStart);
  assert.equal(answerTimes.length,size);
  stats.answerP95Ms=pct(answerTimes);
  stats.answerWorstMs=Math.round(Math.max(...answerTimes));
  stats.joinP95Ms=pct(joins);
  stats.joinWorstMs=Math.round(Math.max(...joins));
  stats.initialBytes=stats.bytes;
  stats.initialStorageBytes=stats.writtenBytes;
  stats.initialAuthCalls=stats.authCalls;
  const full=device(size+1);
  await full.app.enter(false);
  assert.ok(full.log.ended && !full.log.state,'extra listener must be refused');
  for (const d of students.slice(0,2)){
    await host.app.action('invite',d.log.state.seat);
    await d.app.action('sync');
    assert.equal(d.log.captures,0);
    await d.app.action('speak');
    assert.equal(d.log.captures,1);
  }
  await sync();
  const dropped=students.filter(d=>d.log.dropped).length;
  assert.equal(dropped,recovery?Math.floor(size/10):0);
  assert.equal(stats.answers,size*3+dropped);
  if(!recovery)assert.equal(streams.size,3*(size+1));
  if(recovery){
    // Lose only the teacher path on a quarter of the listeners after the two
    // guests have joined. No participant may acquire a new mic or seat.
    const listeners=students.filter((d,i)=>(i+1)%4===0);
    const previous=listeners.map(d=>d.log.state.seat);
    const before=performance.now();
    await Promise.all(listeners.map(async d=>{
      const peer=d.app.peers.get(host.log.state.seat).pc;
      peer.connectionState='failed';peer.onconnectionstatechange();
      assert.equal(d.log.state.streams.size,2);
      await waitForRepair(()=>d.log.state.streams.size===3 && !d.app.repairTimer);
      await d.app.tail;
      assert.equal(d.log.captures,0);
    }));
    stats.recoveryMs=Math.round(performance.now()-before);
    stats.lostAnswers=dropped;
    stats.repairedListeners=listeners.length;
    assert.equal(stats.answers,size*3+dropped+listeners.length);
    assert.deepEqual(listeners.map(d=>d.log.state.seat),previous);
    assert.equal(service.room.links.length,3*(size+1));
  }
  for(const d of audience)assert.equal(d.log.state.streams.size,d.log.state.microphone?2:3);
  // Restart the room controller. Only persisted state is carried over.
  service=new TestRoom(ctx,env);
  await Promise.all(students.slice(0,25).map((d,i)=>d.app.action('ask','Question '+i)));
  await sync();
  assert.equal(host.log.state.questions.length,25);
  for(const d of students)assert.equal(d.log.state.total,size+1);
  if(process.env.WATCH && size===300 && shared){
    // Run a real 20-second wait with 301 authenticated test clients. A quiet
    // seat does not hold up the teacher or other local actions.
    const checks=stats.authCalls;
    const start=performance.now();
    await Promise.all(audience.map(d=>d.app.observe()));
    stats.watchMs=Math.round(performance.now()-start);
    stats.watchChecks=stats.authCalls-checks;
    assert.ok(stats.watchMs>=19500);
    assert.equal(stats.watchChecks,2*audience.length);
    // A change wakes all waiting clients. Only a fresh sync can read it.
    const next=audience.map(d=>d.app.observe());
    await sleep(500);
    await host.app.action('remove',host.log.state.questions[0].id);
    await Promise.all(next);
    for(const d of audience)assert.equal(d.log.state.questions.length,24);
  }
  const before=stats.bytes;
  const roundTimes=[];
  const rounds=recovery ? 6 : stats.watchMs ? Math.max(1,heartbeatRounds-3) : heartbeatRounds;
  for(let i=0;i<rounds;i++){
    const start=performance.now();await sync();roundTimes.push(performance.now()-start);
  }
  stats.steadyBytesPerRound=Math.round((stats.bytes-before)/rounds);
  stats.steadyRoundP95Ms=pct(roundTimes);
  for(const d of students.slice(0,2))await host.app.action('demote',d.log.state.seat);
  await sync();
  for(const d of students){
    assert.equal(d.log.state.microphone,false);
    assert.equal(d.log.state.streams.size,1);
  }
  host.app.close();
  await new Promise(resolve=>setImmediate(resolve));
  await Promise.all(pending);
  await sync();
  stats.alarmRuns=0;
  while(db.get('retry')?.length){
    const closed=stats.closed;
    await service.alarm();
    assert.ok(stats.closed-closed<=35);
    assert.ok(++stats.alarmRuns<50);
  }
  for(const d of audience){
    assert.ok(d.log.ended && !d.log.playing);
    assert.equal(d.log.captures,d.log.stops);
    assert.equal(d.log.peers,0);
    const notices=(d.log.dropped?1:0)+(recovery && audience.indexOf(d)>0 && audience.indexOf(d)%4===0?1:0);
    assert.deepEqual(d.log.warning,Array(notices).fill('Reconnecting to lecture audio…'));
  }
  assert.equal(streams.size,0);
  assert.ok(!db.has('room') && ![...db.keys()].some(k=>k.startsWith('seat:')));
  assert.equal(stats.throttled,0);
  assert.equal(stats.publications,3);
  assert.ok(stats.peakRTC<=24);
  stats.maxRequestMs=Math.round(Math.max(...deadlines));
  return {...stats,heartbeatRounds:rounds,passed:true};
}
const realFetch=globalThis.fetch;
try {
  for(const size of [25,100,150,300]) {
    for (const shared of [true,false]) {
      if(process.env.SHARED_ONLY && !shared)continue;
      console.log(JSON.stringify(await trial(size,shared)));
    }
  }
} finally {globalThis.fetch=realFetch;}
