// Run at repository root with a local Miniflare 4 installation and workerd
// supporting the deployed compatibility date. Block all outbound network traffic.
// The loopback pool limits Windows TCP connections, not the number of seats.
const {Miniflare}=require('miniflare'), fs=require('fs'),assert=require('assert/strict');
const script=fs.readFileSync('lecture/worker.mjs','utf8').replace('export class Lecture {','class Base {').replace('export default {','const route = {')+`
export class Lecture extends Base {
  get limit(){return 301;}
  async rtc(path,body){
    await new Promise(resolve=>setTimeout(resolve,8));
    if(path==='new')return {sessionId:'id-'+crypto.randomUUID()};
    if(path.endsWith('/tracks/new'))return {sessionDescription:{type:body.tracks[0].location==='local'?'answer':'offer'},tracks:[{mid:'0'}]};
    return {};
  }
}
export default {fetch(req,env){return env.PILOT.get(env.PILOT.idFromName('fake')).fetch(req)}};
`;
const mf=new Miniflare({workers:[{modules:true,script,compatibilityDate:'2026-10-01',durableObjects:{PILOT:{className:'Lecture',useSQLite:true}},outboundService:()=>new Response('',{status:500})}]});
async function test(size){
 const room=crypto.randomUUID(),actor=(host=false)=>({id:crypto.randomUUID(),name:'@local',host});
 let slots=Number(process.env.LOOPBACK_POOL || 64);const wait=[]; const post=async(actor,action,seat,args={})=>{
  if(slots)slots--;else await new Promise(r=>wait.push(r)); const res=await mf.dispatchFetch("https://offline.invalid/seat",{method:'POST',body:JSON.stringify({actor,input:{room,action,seat,version:2,...args}})});
  const data=await res.json(); if(wait.length)wait.shift()();else slots++;
  assert.equal(res.status,200,action+': '+JSON.stringify(data).slice(0,150));
  return data;
 };
 const teacher=actor(true),host=(await post(teacher,'start')).seat;
 const sdp='m=audio 9 UDP/TLS/RTP/SAVPF 111';
 const publication=(await post(teacher,'publish',host,{description:{type:'offer',sdp},mid:'0'})).media.id;
 const start=Date.now();
 const clients=await Promise.all(Array.from({length:size},async()=>{
  const c=actor(),{seat}=await post(c,'join');
  const {media}=await post(c,'listen',seat,{target:host,publication});
  await post(c,'answer',seat,{target:media.id,description:{type:'answer',sdp}});
  return {c,seat};
 }));
 const ms=Date.now()-start;
 for(let step=0;step<2;step++)await Promise.all(clients.map(async p=>{
   const state=await post(p.c,'sync',p.seat,{known:p.revision});
   if(step)assert.equal(state.unchanged,true);else assert.equal(state.total,size+1);
   p.revision=state.revision;
 }));
 if(process.env.WATCH){
   slots++; // Keep one connection available for the teacher while every student waits.
   const watching=clients.map(p=>post(p.c,'sync',p.seat,{known:p.revision,wait:true}));
   await new Promise(done=>setTimeout(done,800));
   await post(teacher,'ask',host,{text:'Test question'});
   const updates=await Promise.all(watching);
   for(const change of updates)assert.ok(change.refresh===true||change.questions?.length===1);
   assert.ok(updates.some(change=>change.refresh===true));
 }
 await post(teacher,'leave',host);
 assert.ok((await post(teacher,'status')).available);
 console.log(JSON.stringify({size,ms,passed:true}));
}
(async()=>{try{for(const n of [25,100,150,300])await test(n)}finally{await mf.dispose()}})().catch(e=>{console.error(e);process.exitCode=1});
