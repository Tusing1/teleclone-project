import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const load=(name,imports={},env={})=>{
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync(new URL('../src/lib/'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
 vm.runInNewContext(outputText,{exports,require:id=>imports[id],Blob,TextEncoder,crypto,Response,setTimeout,...env});return exports;
};
test('resume attempts are private to each account, ordered, bounded and expire',async()=>{
 const saved=new Map();
 const lib=load('quizDraft',{'./localNotes':{readNote:(owner,key)=>saved.get(owner+key),writeNote:(owner,key,data)=>saved.set(owner+key,data)}});
 const slot=await lib.quizSlot('invite-secret');
 assert(!slot.includes('invite-secret'));
 const draft={step:2,answers:[1,3],ids:[0,3,4]};
 await lib.rememberQuiz('a',slot,draft);
 assert.deepEqual(await lib.resumeQuiz('a',slot),draft);
 assert.equal(await lib.resumeQuiz('b',slot),undefined);
 assert(lib.validProgress(draft,[0,3,4]));assert(!lib.validProgress(draft,[0,4,3]));
 assert(!lib.validProgress({...draft,step:4},draft.ids));assert(!lib.validProgress({...draft,answers:[1,99]},draft.ids));
 saved.get('a'+slot).expires=1;
 assert.equal(await lib.resumeQuiz('a',slot),undefined);
 assert.equal(saved.get('a'+slot),null);
});
test('Study Mode only accepts the host, delivers the current page to a late listener and clears on leave',async()=>{
 const {StudyRoom,documentId}=load('studyRoom');
 const host=new StudyRoom(),guest=new StudyRoom(),pipes=[];
 const peer={createDataChannel(label,options){assert.equal(options.id,42);const p={readyState:'open',send(s){pipes[1].onmessage({data:s})},close(){}};pipes.push(p);return p}};
 const file=await documentId('https://example.test/course.pdf');
 host.begin('a','a');guest.begin('b','a');host.share({file,page:2});
 guest.attach(peer,'stranger');assert.equal(pipes.length,0);
 host.attach(peer,'b');guest.attach(peer,'a');pipes[0].onopen();
 assert.equal(guest.read().page,2);guest.share({file,page:6});assert.equal(guest.read().page,2);
 for(const data of ['bad','{"file":"file","page":2}',JSON.stringify({file,page:1.4})])pipes[1].onmessage({data});
 assert.equal(guest.read().page,2);host.share({file,page:3});assert.equal(guest.read().page,3);
 host.share(null);assert.equal(guest.read(),null);
 guest.end();host.end();assert.equal(host.teaching,false);
});
test('PDF search matches normalized text on several pages, not scanned images, and stops on close',async()=>{
 const {findPages}=load('pdfFind');
 const doc={numPages:3,getPage:async i=>({getTextContent:async()=>({items:i===2?[]:[{str:'The'},{str:'HEART'}]})})};
 const abort=new AbortController();let result;
 assert(await findPages(doc,' the heart ',abort.signal,h=>{result=h}));
 assert.deepEqual(Array.from(result,v=>v.page),[1,3]);
 abort.abort();await findPages(doc,'heart',abort.signal,()=>assert.fail('cancelled'));
 assert.equal(await findPages({...doc,getPage:()=>doc.getPage(2)},'heart',new AbortController().signal,()=>{}),false);
});
function download(env){
 const map=new Map(),calls=[];
 const lib=load('resumeDownload',{'idb-keyval':{set:async(k,v)=>map.set(k,v),get:async k=>map.get(k),del:async k=>map.delete(k),keys:async()=>[...map.keys()]},
 './attachments':{fetchAttachment:async(url,params)=>{calls.push(params?.headers.Range);return env.shift()()}}});
 return {map,calls,...lib}
}
const interrupted=()=>new Response(new Uint8Array([1,2,3]),{headers:{ETag:'"v1"','Content-Length':'6'}});
const suffix=(tag='v1',range='3-5/6')=>new Response(new Uint8Array([4,5,6]),{status:206,headers:{'Content-Range':'bytes '+range,ETag:'"'+tag+'"'}});
test('interrupted file continues from last byte, keeps partial separate and rechecks access',async()=>{
 const d=download([interrupted,()=>suffix()]);
 await assert.rejects(d.resumeDownload('a','url'),/Incomplete/);
 assert.equal(d.map.size,1);
 const finished=await d.resumeDownload('a','url');
 assert.deepEqual(Array.from(new Uint8Array(await finished.arrayBuffer())),[1,2,3,4,5,6]);
 assert.deepEqual(d.calls,[undefined,'bytes=3-']);await d.clearParts('a','url');assert.equal(d.map.size,0);
});
test('new owner, changed validators, incorrect ranges and revoked access never append old bytes',async()=>{
 for(const result of [()=>suffix('v2'),()=>suffix('v1','1-3/6'),()=>new Response('',{status:416})]){
   const d=download([interrupted,result,()=>new Response('new')]);
   await assert.rejects(d.resumeDownload('a','url'));assert.equal(await (await d.resumeDownload('a','url')).text(),'new');
   assert.equal(d.calls.length,3);
 }
 const d=download([interrupted,()=>new Response('other'),()=>new Response('',{status:403})]);
 await assert.rejects(d.resumeDownload('a','url'));
 assert.equal(await (await d.resumeDownload('b','url')).text(),'other');assert.equal(d.calls[1],undefined);
 await assert.rejects(d.resumeDownload('a','url'));assert.equal(d.map.size,0);
});

function recovery(first=true){
 const timers=new Map(),events=new Map(),offers=[],states=[];
 let serial=0,packets=0,poll;
 const window={addEventListener:(k,f)=>events.set(k,f),removeEventListener:k=>events.delete(k),
 setTimeout:(fn,ms)=>{timers.set(++serial,{fn,ms});return serial},clearTimeout:id=>timers.delete(id),
 setInterval:fn=>{poll=fn;return 10},clearInterval:()=>poll=undefined,dispatchEvent(){}};
 const navigator={onLine:true};
 const pc={iceConnectionState:'connected',connectionState:'connected',signalingState:'stable',
   async createOffer(opts){assert(opts.iceRestart);return {type:'offer',sdp:'ok'}},
   async setLocalDescription(d){this.signalingState=d.type==='rollback'?'stable':'have-local-offer'},
   async getStats(){return [{type:'inbound-rtp',kind:'audio',packetsReceived:packets}]},
   getReceivers(){return [{track:{kind:'audio',muted:true}}]}};
 const {recoverPeer}=load('callRecovery',{}, {window,navigator,CustomEvent:class {}});
 const stop=recoverPeer(pc,{monitorAudio:true,current:()=>true,first,status:s=>states.push(s),offer:async o=>offers.push(o),configuration:async()=>({})});
 const tick=async()=>{
   const [id,t]=[...timers][0];timers.delete(id);t.fn();await new Promise(resolve=>setImmediate(resolve));return t.ms;
 };
 return {pc,stop,events,timers,offers,states,tick,navigator,sample:async n=>{packets=n;await poll()}};
}
test('short handovers cancel, persistent failure restarts the same peer, online and cleanup work',async()=>{
 const a=recovery();a.pc.connectionState='disconnected';a.pc.onconnectionstatechange();
 assert.equal(a.timers.size,1);a.pc.connectionState='connected';a.pc.onconnectionstatechange();assert.equal(a.timers.size,0);
 a.pc.iceConnectionState='failed';a.pc.oniceconnectionstatechange();assert.equal(await a.tick(),500);assert.equal(a.offers.length,1);
 a.navigator.onLine=false;a.events.get('offline')();assert.equal(a.timers.size,0);
 a.navigator.onLine=true;a.events.get('online')();await a.tick();assert.equal(a.offers.length,2);
 a.pc.iceConnectionState='completed';a.pc.oniceconnectionstatechange();assert.equal(a.states.at(-1),'connected');
 assert.equal(a.timers.size,0);a.stop();assert.equal(a.events.size,0);
});
test('muted indicator alone cannot restart healthy audio, stalled packets can, retries stop',async()=>{
 const a=recovery(false);
 for(let i=1;i<7;i++)await a.sample(i);
 assert.equal(a.timers.size,0);for(let i=0;i<3;i++)await a.sample(6);
 assert.equal(await a.tick(),1500);await a.sample(56);assert.equal(a.timers.size,0);assert.equal(a.states.at(-1),'connected');
 a.pc.connectionState='failed';a.pc.onconnectionstatechange();
 for(let i=0;i<5;i++)await a.tick();
 assert.equal(a.states.at(-1),'disconnected');assert.equal(a.timers.size,0);a.stop();
});
