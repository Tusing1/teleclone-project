import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
import { Lecture } from '../lecture/worker.mjs';

const src=readFileSync(new URL('../src/lib/lecture.ts',import.meta.url),'utf8');
const code=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const desc=type=>({type,sdp:'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'});
const room=crypto.randomUUID();
function roomService(){
  const m=new Map();
  const server=new Lecture({storage:{put:(k,v)=>m.set(k,structuredClone(v)),get:k=>structuredClone(m.get(k)),delete:k=>m.delete(k),setAlarm(){} }},{});
  server.rtc=async (path,body)=>{
    if (path==='new') return {sessionId:crypto.randomUUID()};
    return path.endsWith('tracks/new') ? {sessionDescription:desc(body.sessionDescription?'answer':'offer'),tracks:[{mid:'0'}]} : {};
  };
  return server;
}
function client(server,host,platform='android'){
  const id=crypto.randomUUID();
  const log={leaves:0,captures:0,active:false,service:[],errors:[],ended:[],closed:0,stopped:0,peers:0,uploads:0};
  const api={};
  const modules={
    '@/integrations/supabase/client':{supabase:{auth:{getSession:()=>({data:{session:{user:{id},access_token:'test'}}})}}},
    './android':{android:platform==='android',ios:platform==='ios',nativeDevice:true,device:{audio:async value=>{log.service.push(value)}}},
    './callActivity':{hasActiveCall:()=>log.active,holdCallActivity:()=>{log.active=true;return ()=>{log.active=false}}}
  };
  class Peer {
    constructor(){this.connectionState=log.transport;log.peers++;this.iceGatheringState='complete';log.lastPeer=this}
    addTransceiver(track,options){log.uploads++;assert.equal(options.direction,'sendonly');return {mid:'0'}}
    async setLocalDescription(d){this.localDescription={toJSON:()=>d}}
    async setRemoteDescription(d){if(d.type==='offer') this.ontrack({track:{kind:'audio'}})}
    createAnswer(){return desc('answer')}
    createOffer(){return desc('offer')}
    close(){log.closed++}
  }
  const context={exports:api,require:name=>modules[name],setTimeout:(fn,ms)=>ms===12000 && log.transport?(log.expire=fn,undefined):setTimeout(fn,ms),clearTimeout,AbortController,AbortSignal,
    setInterval() {return 1}, clearInterval(){}, RTCPeerConnection:Peer, MediaStream:class {},
    navigator:{mediaDevices:{getUserMedia:async()=>{log.captures++;return {getAudioTracks:()=>[{enabled:true,stop:()=>log.stopped++}]}}}},
    fetch:async (url,{body})=>{
      assert.equal(url,'https://studygram-lectures.juliustusing1.workers.dev/lecture');
      const {action}=JSON.parse(body);
      if(action==='leave')log.leaves++;
      if(action==='sync' && log.denied) return new Response('Forbidden',{status:403});
      if(action==='answer' && log.lost){
        log.lost=false;
        await server.fetch(new Request('https://test.invalid',{method:'POST',body:JSON.stringify({
          actor:{id,name:'Listener',host},input:JSON.parse(body)
        })}));
        throw new TypeError('Lost reply');
      }
      return server.fetch(new Request('https://test.invalid',{method:'POST',body:JSON.stringify({
        actor:{id,name:host?'Teacher':'Listener',host},input:JSON.parse(body)
      })}));
    }};
  vm.runInNewContext(code,context);
  const app=new api.LectureSession(id,room,state=>log.state=state,msg=>log.ended.push(msg),msg=>log.errors.push(msg));
  return {app,log};
}
for(const platform of ['android','ios']) test(`two simulated ${platform} clients listen without mic, opt into speech, return to listening and end`,async()=>{
  const server=roomService(), teacher=client(server,true,platform), student=client(server,false,platform);
  await teacher.app.enter(true);
  assert.equal(teacher.log.uploads,1);
  await student.app.enter(false);
  assert.equal(student.log.captures,0);
  assert.equal(student.log.state.streams.size,1);
  assert.equal(student.log.service.at(-1).listen,true);
  await student.app.action('speak');
  assert.equal(student.log.captures,0);
  await student.app.action('ask','Is this on page 2?');
  await teacher.app.action('invite',student.log.state.seat);
  assert.equal(teacher.log.state.questions[0].text,'Is this on page 2?');
  await student.app.action('sync');
  assert.equal(student.log.captures,0);
  await student.app.action('speak');
  assert.equal(student.log.captures,1);
  assert.equal(student.log.service.at(-1).listen,false);
  student.app.toggle(true);
  assert.equal(student.log.state.muted,true);
  await teacher.app.action('sync');
  assert.equal(teacher.log.state.streams.size,1);
  assert.equal(teacher.log.uploads,1);
  await teacher.app.action('demote',student.log.state.seat);
  await student.app.action('sync');
  assert.equal(student.log.stopped,1);
  assert.equal(student.log.service.at(-1).listen,true);
  teacher.app.close();
  await new Promise(resolve=>setImmediate(resolve));
  await student.app.action('sync');
  assert.equal(teacher.log.leaves,1);
  assert.equal(student.log.leaves,0);
  for(const {log} of [teacher,student]){
    assert.deepEqual(log.errors,[]);
    assert.equal(log.active,false);
    assert.equal(log.closed,log.peers);
    assert.equal(log.stopped,1);
    assert.equal(log.service.at(-1).active,false);
  }
});
test('opening the pilot cannot take over an existing regular call',async()=>{
  const {app,log}=client(roomService(),true);
  log.active=true;
  await assert.rejects(app.enter(true),/Leave your current call first/);
  assert.equal(log.captures,0);
  assert.equal(log.service.length,0);
});

test('an interrupted guest answer recovers on the next unchanged sync without losing the teacher',async()=>{
  const server=roomService(), teacher=client(server,true), guest=client(server,false), viewer=client(server,false);
  await teacher.app.enter(true);
  await guest.app.enter(false);
  await viewer.app.enter(false);
  await teacher.app.action('invite',guest.log.state.seat);
  await guest.app.action('sync');
  await guest.app.action('speak');
  const rtc=server.rtc;
  let fail=true;
  server.rtc=async(path,...args)=>{
    if(fail && path.endsWith('/renegotiate')){fail=false;throw Error('connection interrupted');}
    return rtc(path,...args);
  };
  await viewer.app.action('sync');
  assert.equal(viewer.log.errors.length,1);
  await viewer.app.action('sync');
  assert.equal(viewer.log.state.streams.size,2);
  assert.equal(viewer.log.captures,0);
  assert.equal(viewer.log.ended.length,0);
  assert.equal(server.room.links.filter(l=>l.seat===viewer.log.state.seat).length,2);
  await server.alarm();
  teacher.app.close();guest.app.close();viewer.app.close();
});

async function until(check){
  const until=Date.now()+4500;
  while(!check() && Date.now()<until) await new Promise(done=>setTimeout(done,20));
  assert.ok(check());
}
test('a lost first answer and a failed receiver recover in the same seat without opening the microphone',async()=>{
  const server=roomService(),teacher=client(server,true),s=client(server,false);
  await teacher.app.enter(true);
  s.log.lost=true;
  await s.app.enter(false);
  const seat=s.log.state.seat;
  await until(()=>s.log.state.streams.size===1 && s.log.peers===2);
  const old=s.log.lastPeer;
  old.connectionState='failed';old.onconnectionstatechange();
  assert.equal(s.log.state.streams.size,0);
  await until(()=>s.log.state.streams.size===1 && s.log.peers===3);
  old.onconnectionstatechange();
  assert.equal(s.log.state.seat,seat);
  assert.equal(s.log.state.streams.size,1);
  assert.equal(s.log.captures,0);
  assert.equal(s.log.leaves,0);
  assert.equal(server.room.links.filter(l=>l.seat===seat).length,1);
  assert.equal(teacher.log.stopped,0);
  s.app.close();teacher.app.close();
});
test('recovery honors a non-JSON access denial and cannot rejoin after leaving',async()=>{
  const server=roomService(),teacher=client(server,true),s=client(server,false),other=client(server,false);
  await teacher.app.enter(true);
  for(const c of [s,other]){
    await c.app.enter(false);
    const peer=c.log.lastPeer;
    peer.connectionState='failed';peer.onconnectionstatechange();
  }
  s.log.denied=true;
  other.app.close();
  await until(()=>!s.log.active);
  assert.equal(s.log.ended.length,1);
  for(const c of [s,other]){
    assert.equal(c.log.peers,1);
    assert.equal(c.log.captures,0);
    assert.equal(c.log.closed,1);
    assert.equal(c.app.repairTimer,undefined);
  }
  teacher.app.close();
});
test('a failed publishing connection closes capture and never reopens the microphone',async()=>{
  const teacher=client(roomService(),true);
  await teacher.app.enter(true);
  teacher.log.lastPeer.connectionState='failed';
  teacher.log.lastPeer.onconnectionstatechange();
  assert.equal(teacher.log.stopped,1);
  assert.equal(teacher.log.active,false);
  assert.equal(teacher.app.repairTimer,undefined);
});

test('stalled receiver setup is replaced once, and a connected silent speaker stays connected',async()=>{
  const server=roomService(),teacher=client(server,true),s=client(server,false);
  await teacher.app.enter(true);
  s.log.transport='connecting';
  await s.app.enter(false);
  const seat=s.log.state.seat;
  const expired=s.log.expire;
  expired();
  await until(()=>s.log.peers===2 && s.log.state.streams.size===1);
  expired();
  s.log.lastPeer.connectionState='connected';
  s.log.lastPeer.onconnectionstatechange();
  s.log.expire();
  assert.equal(s.log.state.seat,seat);
  assert.equal(s.log.closed,1);
  assert.equal(s.log.captures,0);
  assert.equal(s.app.repairTimer,undefined);
  s.app.close();teacher.app.close();
});
