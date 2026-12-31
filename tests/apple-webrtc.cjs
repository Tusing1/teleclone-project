// Optional integration test. Requires playwright-core and a local Chromium browser.
// Only the contact list, signaling backend, hardware and platform actions are simulated.
const { chromium } = require('playwright-core');
const { build } = require('esbuild');
const assert = require('node:assert/strict');
const path = require('node:path');

async function bundle() {
  const mocks = {
    './useAuth': 'import {createContext,useContext} from "react"; export const ID=createContext(null); export const useAuth=()=>({user:useContext(ID)})',
    './useCallPreferences': 'export const getCallPreferences=()=>({noiseSuppression:true});export const updateCallPreference=()=>{}',
    '@/lib/android': 'export const ios=true',
    '@/lib/appleCalls': 'export const systemCommand=async(_,id,op)=>{window.actions.push(op);return true}',
    '@/lib/attachments': 'export const uploadAttachment=()=>{throw Error("Unexpected upload")}',
    '@/lib/savedMessages': 'export const getSavedMessages=()=>{throw Error("Unexpected save")}',
    '@/lib/recordingMixer': 'export const createRecordingMixer=()=>{throw Error("Unexpected recording")}',
    '@/lib/webrtc': 'export const getTurnCredentials=async()=>({iceServers:[]});export const FALLBACK_ICE_SERVERS=[]',
    '@/integrations/supabase/client': 'export const supabase=window.mockDB',
    sonner: 'export const toast={info(){},warning(){},error(msg){throw Error(msg)}}',
  };
  const result = await build({
    stdin: { resolveDir: process.cwd(), loader:'jsx', contents: `
      import {createRoot} from 'react-dom/client';
      import {ID} from './useAuth';
      import {useLiveStream} from './src/hooks/useLiveStream';
      import {RemoteAudioPlayer} from './src/components/chat/RemoteAudioPlayer';
      const nodes = window.nodes = {};
      function Person({id}) {
        const room=useLiveStream("room",true);
        nodes[id]=room;
        return [...room.remoteStreams.entries()].map(([peer,stream])=>
          <RemoteAudioPlayer key={peer} stream={stream}/>);
      }
      const root=createRoot(document.body.appendChild(document.createElement("div")));
      root.render(["a","b"].map(id=><ID.Provider key={id} value={{id}}><Person id={id}/></ID.Provider>));
      window.stopTest=()=>root.unmount();
    ` },
    jsx:'automatic', bundle:true, write:false, define:{'process.env.NODE_ENV':'"production"'},
    plugins:[{name:'isolated',setup(builder) {
      builder.onResolve({filter:/.*/},({path:id})=>{
        if(Object.hasOwn(mocks,id))return {path:id,namespace:'mock'};
        if(id.startsWith('@/'))return {path:path.resolve('src',id.slice(2)+'.ts')};
      });
      builder.onLoad({filter:/.*/,namespace:'mock'},({path:id})=>({contents:mocks[id],resolveDir:process.cwd()}));
    }}]
  });
  return result.outputFiles[0].text;
}

function isolate() {
  window.actions=[];
  window.peers=[];
  window.mediaRequests=0;
  navigator.mediaDevices.getUserMedia=async()=>{window.mediaRequests++;throw Error('Real microphone prohibited')};
  window.RTCPeerConnection=class extends RTCPeerConnection {
    constructor(config) {
      if(config.iceServers.length)throw Error('External relay not allowed');
      super(config);
      window.peers.push(this);
    }
  };
  const listeners=new Set();
  const tables={
    calls:[{id:'call',call_type:'voice',started_by:'a',is_active:true,started_at:new Date().toISOString(),conversation_id:'room'}],
    conversation_participants:['a','b'].map(user_id=>({conversation_id:'room',user_id,role:'member'})),
    study_directory:['a','b'].map(user_id=>({user_id,username:user_id})),
    call_participants:[],call_signals:[]
  };
  window.mockDB={
    channel(){
      const group={on(_,options,fn){if(options.table==='call_signals')this.signal=fn;return this},
        subscribe(fn){listeners.add(this);fn?.('SUBSCRIBED');return this}};
      return group;
    },
    removeChannel(group){listeners.delete(group)},
    from(table){
      const filters=[];
      return {
        select(){return this},limit(){return this},order(){return this},
        eq(k,v){filters.push(row=>row[k]===v);return this},
        is(k,v){return this.eq(k,v)},
        gte(k,v){filters.push(row=>row[k]>=v);return this},
        in(k,v){filters.push(row=>v.includes(row[k]));return this},
        single(){this.one=true;return this},maybeSingle(){return this.single()},
        insert(row){this.add=row;return this},update(row){this.change=row;return this},
        then(resolve,reject){
          if(this.add){
            const entry={id:crypto.randomUUID(),created_at:new Date().toISOString(),...this.add};
            tables[table].push(entry);
            if(table==='call_signals')setTimeout(()=>listeners.forEach(sub=>sub.signal?.({new:entry})),5);
          }
          const rows=tables[table].filter(row=>filters.every(predicate=>predicate(row)));
          if(this.change)rows.forEach(row=>Object.assign(row,this.change));
          return Promise.resolve({data:this.one?rows[0]||null:rows,error:null}).then(resolve,reject);
        }
      };
    }
  };
}

async function exercise(system) {
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const ctx=new AudioContext({sampleRate:48000});
  await ctx.resume();
  const sources=[];
  for(const [id,frequency] of [['a',315],['b',487]]){
    const source=ctx.createOscillator(),dest=ctx.createMediaStreamDestination();
    source.frequency.value=frequency;
    source.connect(dest);
    source.start();
    sources.push(dest.stream.getAudioTracks()[0]);
    await window.nodes[id].joinStream('call',false,dest.stream,system && id==='b');
  }
  const read=async()=>Promise.all(window.peers.map(async pc=>{
    const rows=[...(await pc.getStats()).values()];
    const audio=rows.find(r=>r.type==='inbound-rtp'&&r.kind==='audio');
    return {packets:audio?.packetsReceived||0,energy:audio?.totalAudioEnergy||0};
  }));
  let received;
  for(let i=0;i<80;i++){
    await wait(150);
    received=await read();
    if(received.length===2 && received.every(r=>r.packets>=40 && r.energy>0))break;
  }
  const control=action=>window.dispatchEvent(new CustomEvent('studygram-apple-control',
    {detail:{owner:'b',event:'call',chat:'room',action}}));
  if(system){
    for(const action of ['mute','unmute','interrupt','unmute']){
      control(action);
      await wait(500);
      if(sources[1].enabled!==(action==='unmute'))throw Error('Wrong sender state for '+action);
      const before=await read();
      await wait(450);
      const after=await read();
      const heard=after.filter((r,i)=>r.energy>before[i].energy+0.001).length;
      if(heard!==(action==='unmute'?2:1))throw Error('Wrong received audio for '+action);
    }
    control('end');
  } else await window.nodes.b.leaveStream();
  await window.nodes.a.leaveStream();
  const stopped=sources.every(t=>t.readyState==='ended')&&window.peers.every(pc=>pc.connectionState==='closed');
  window.stopTest();
  await ctx.close();
  return {received,stopped,actions:window.actions,mediaRequests:window.mediaRequests};
}

(async()=>{
  const js=await bundle();
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined,headless:true,
    args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});
  try{
    for(const system of [false,true]){
      const page=await browser.newPage();
      const errors=[];
      page.on('pageerror',err=>errors.push(err.message));
      await page.route('**/*',route=>route.request().url()==='http://localhost/'?
        route.fulfill({contentType:'text/html',body:'<body></body>'}):route.abort());
      await page.goto('http://localhost/');
      await page.evaluate(isolate);
      await page.addScriptTag({content:js});
      await page.waitForFunction(()=>window.nodes?.a?.activeStream&&window.nodes?.b?.activeStream,null,{timeout:5000});
      const result=await page.evaluate(exercise,system);
      assert.deepEqual(errors,[]);
      assert.equal(result.mediaRequests,0);
      assert.equal(result.received.length,2);
      assert(result.received.every(r=>r.packets>=40 && r.energy>0));
      assert(result.stopped);
      assert.deepEqual(result.actions,system?['permit','permit','connected','muted','muted','muted','finish']:[]);
      console.log(system?'Simulated Apple answer':'Ordinary call',result.received,'tracks stopped');
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1});
