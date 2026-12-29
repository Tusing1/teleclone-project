import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { z } from 'zod';
function compile(path, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports, ...globals });
  return exports;
}
const rules = compile('../supabase/functions/_shared/securityRules.ts');
test('self-sync needs actual parent membership', () => {
  assert.equal(rules.canSyncDiscussion(null,true,'add'),false);
  assert.equal(rules.canSyncDiscussion('member',true,'add'),true);
  assert.equal(rules.canSyncDiscussion('member',false,'add'),false);
});
test('only administrators sync others or remove discussion members', () => {
  assert.equal(rules.canSyncDiscussion('member',true,'remove'),false);
  assert.equal(rules.canSyncDiscussion('admin',false,'sync_all'),true);
});
test('a direct chat requires an accepted friendship or two likes', () => {
  assert.equal(rules.canCreateDirectChat(false,true,false),false);
  assert.equal(rules.canCreateDirectChat(false,false,false),false);
  assert.equal(rules.canCreateDirectChat(false,true,true),true);
  assert.equal(rules.canCreateDirectChat(true,false,false),true);
});
const me='00000000-0000-4000-8000-000000000001', peer='00000000-0000-4000-8000-000000000002';
function handler(name,{role=null,target=true,ban=false,friend=false,likes=false,user={id:me}}={}) {
 let run; const writes=[];
 const client={rpc: async (name,args)=>{
   if(name==='study_sync_discussion') {
     if(ban || !target || !rules.canSyncDiscussion(role,args.peer===me,args.operation))return {data:false,error:{code:'42501'}};
     writes.push([name,args]); return {data:true,error:null};
   }
   if(name==='study_direct_chat') {
     if(ban || !(friend||likes))return {data:null,error:{code:'42501'}};
     writes.push([name,args]); return {data:'direct-id',error:null};
   }
   if(name==='get_or_create_saved_messages') {
     writes.push([name,args]); return {data:'saved-id',error:null};
   }
   if(name==='study_create_room') {
     if(args.peers.length&&!friend)return {data:null,error:{code:'42501'}};
     writes.push([name,args]); return {data:{id:'room'},error:null};
   }
   throw Error('Unexpected operation');
 },auth:{getUser:async()=>({data:{user},error:null})},from:table=>{
  const q={select(){return this},eq(){return this},or(){return this},limit(){return this},maybeSingle(){this.one=true;return this},single(){this.one=true;return this},in(){return this},order(){return this},insert(v){writes.push([table,v]);return this},then(resolve,reject){
   let data=[];
   if(table==='conversation_participants') data=this.one ? (role?{role,id:'membership'}:null):[];
   if(table==='channel_banned_users') data=ban?{id:'ban'}:null;
   if(table==='friend_requests') data=friend?[{id:'friend'}]:[];
   if(table==='user_swipes') data=likes?[{id:'like'}]:[];
   if(table==='conversations') data={id:'new-chat',linked_discussion_id:'discussion'};
   return Promise.resolve({data,error:null}).then(resolve,reject);
  }}; return q;
 }};
 compile(`../supabase/functions/${name}/index.ts`,{Deno:{serve:fn=>run=fn,env:{get:()=> 'test'}},Request,Response,console:{log(){},error(){}},require:path=>{
  if(path.includes('/cors')) return {corsHeaders:{}};
  if(path.includes('supabase-js')) return {createClient:()=>client};
  if(path.includes('zod')) return {z};
  if(path.includes('requestBody')) return compile('../supabase/functions/_shared/requestBody.ts',{Response, TextDecoder});
  if(path.includes('securityRules')) return rules;
  throw new Error(path);
 }});
 return {writes,run:body=>run(new Request('https://test.invalid',{method:'POST',headers:{Authorization:'Bearer fake'},body:JSON.stringify(body)}))};
}
test('discussion handler refuses a nonmember self-add before writes',async()=>{
 const h=handler('sync-discussion-members');assert.equal((await h.run({channelId:peer,userId:me,action:'add'})).status,403);assert.equal(h.writes.length,0);
});
test('discussion handler refuses a banned member before writes',async()=>{
 const h=handler('sync-discussion-members',{role:'member',ban:true});assert.equal((await h.run({channelId:peer,userId:me,action:'add'})).status,403);assert.equal(h.writes.length,0);
});
test('direct handler protects participantId and memberIds paths equally',async()=>{
 for(const body of [{participantId:peer},{type:'direct',memberIds:[peer]}]) {const h=handler('create-conversation'); assert.equal((await h.run(body)).status,403); assert.equal(h.writes.length,0);}
});
test('both direct chat formats use a single authenticated operation',async()=>{
 for(const body of [{participantId:peer},{type:'direct',memberIds:[peer]}]){
   const h=handler('create-conversation',{friend:true});
   const result=await h.run(body);
   assert.equal(result.status,200);
   assert.deepEqual(await result.json(),{id:'direct-id'});
   assert.deepEqual(JSON.parse(JSON.stringify(h.writes)),[['study_direct_chat',{peer}]]);
 }
});
test('a blocked connection or ambiguous peer cannot trigger a privileged fallback',async()=>{
 const h=handler('create-conversation',{friend:true,ban:true});
 assert.equal((await h.run({participantId:peer})).status,403);
 for(const body of [{participantId:me},{participantId:peer,memberIds:[me]},{type:'direct',memberIds:[peer,me]},{type:'group',participantId:peer}]) {
   assert.equal((await h.run(body)).status,400);
 }
 assert.equal(h.writes.length,0);
});
test('saved and legacy empty direct requests only open the caller’s saved messages',async()=>{
 for(const body of [{type:'saved',userId:peer},{type:'direct',memberIds:[]}]){
   const h=handler('create-conversation');
   assert.deepEqual(await (await h.run(body)).json(),{id:'saved-id'});
   assert.deepEqual(h.writes,[['get_or_create_saved_messages',undefined]]);
 }
});
test('both changed handlers reject signed-out callers',async()=>{
 for(const name of ['create-conversation','sync-discussion-members']) {const h=handler(name,{user:null});assert.equal((await h.run({})).status,401);assert.equal(h.writes.length,0);}
});
const studies=compile('../src/lib/studyDetails.ts');
test('profile JSON is checked before being used as study details',()=>{
 assert.equal(studies.readStudyDetails('invalid'),null);
 assert.equal(studies.readStudyDetails({course:'Science'}),null);
 const value={course:'Science',qualification:'Diploma',calendar_year:2026,year_of_study:1,semester:1};
 assert.equal(studies.readStudyDetails(value).course,'Science');
});

test('room creation uses session RPC and never inserts members with a privileged client',async()=>{
  for(const friend of [false,true]){
    const h=handler('create-conversation',{friend});
    assert.equal((await h.run({name:'Class',type:'group',memberIds:[peer]})).status, friend?200:403);
    assert.equal(h.writes.length,friend?1:0);
    if(friend)assert.equal(h.writes[0][0],'study_create_room');
  }
});
test('discussion sync accepts no caller-selected destination or role',async()=>{
  const h=handler('sync-discussion-members',{role:'member'});
  assert.equal((await h.run({channelId:peer,userId:me,action:'add',discussionId:me,role:'owner'})).status,200);
  assert.equal(h.writes[0][0],'study_sync_discussion');
  assert.deepEqual(Object.keys(h.writes[0][1]).sort(),['operation','peer','room']);
});
