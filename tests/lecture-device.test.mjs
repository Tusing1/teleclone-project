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
function client(server,host){
  const id=crypto.randomUUID();
  const log={leaves:0,captures:0,active:false,service:[],errors:[],ended:[],closed:0,stopped:0,peers:0,uploads:0};
  const api={};
  const modules={
    '@/integrations/supabase/client':{supabase:{auth:{getSession:()=>({data:{session:{user:{id},access_token:'test'}}})}}},
    './android':{android:true,device:{audio:async value=>{log.service.push(value)}}},
    './callActivity':{hasActiveCall:()=>log.active,holdCallActivity:()=>{log.active=true;return ()=>{log.active=false}}}
  };
  class Peer {
    constructor(){log.peers++;this.iceGatheringState='complete'}
    addTransceiver(track,options){log.uploads++;assert.equal(options.direction,'sendonly');return {mid:'0'}}
    async setLocalDescription(d){this.localDescription={toJSON:()=>d}}
    async setRemoteDescription(d){if(d.type==='offer') this.ontrack({track:{kind:'audio'}})}
    createAnswer(){return desc('answer')}
    createOffer(){return desc('offer')}
    close(){log.closed++}
  }
  const context={exports:api,require:name=>modules[name],setTimeout,clearTimeout,AbortController,AbortSignal,
    setInterval() {return 1}, clearInterval(){}, RTCPeerConnection:Peer, MediaStream:class {},
    navigator:{mediaDevices:{getUserMedia:async()=>{log.captures++;return {getAudioTracks:()=>[{enabled:true,stop:()=>log.stopped++}]}}}},
    fetch:async (url,{body})=>{
      assert.equal(url,'https://studygram-lectures.juliustusing1.workers.dev/lecture');
      if(JSON.parse(body).action==='leave')log.leaves++;
      return server.fetch(new Request('https://test.invalid',{method:'POST',body:JSON.stringify({
        actor:{id,name:host?'Teacher':'Listener',host},input:JSON.parse(body)
      })}));
    }};
  vm.runInNewContext(code,context);
  const app=new api.LectureSession(id,room,state=>log.state=state,msg=>log.ended.push(msg),msg=>log.errors.push(msg));
  return {app,log};
}
test('two simulated Android clients listen without mic, opt into speech, return to listening and end',async()=>{
  const server=roomService(), teacher=client(server,true), student=client(server,false);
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
