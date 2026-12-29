import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
function compile(file,imports={},globals={}){
 const exports={};
 const js=ts.transpileModule(readFileSync('src/'+file+'.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 vm.runInNewContext(js,{exports,require:name=>imports[name],TextEncoder,TextDecoder,crypto:webcrypto,Event,window:{dispatchEvent(){}},...globals});
 return exports;
}
function harness(){
 const store=new Map(), sent=[],online={onLine:true},account={id:'me'},peers=['me','peer'];
 const idb={createStore:()=>store,keys:async()=>[...store.keys()],get:async k=>store.get(k),
  set:async(k,v)=>store.set(k,v),update:async(k,f)=>store.set(k,f(store.get(k))),
  del:async k=>store.delete(k),delMany:async keys=>keys.forEach(k=>store.delete(k))};
 const notes=compile('lib/localNotes',{'idb-keyval':idb});
 const supabase={auth:{getSession:async()=>({data:{session:{user:account}}})},from(table){
  const q={select:()=>q,eq:()=>q,then:ok=>ok({data:peers.map(user_id=>({user_id}))}),
    maybeSingle:async()=>({data:table==='conversations'?{type:'direct'}:sent[0]}),
    insert:async m=>{if(sent.some(old=>old.id===m.id))return {error:{code:'23505'}};sent.push(m);return {error:null};}};
  return q;
 }};
 const api=compile('lib/outbox',{'./localNotes':notes,'./android':{android:false},'@/integrations/supabase/client':{supabase},
  './encryptionSession':{encryptForAccount:async(owner,id)=>{assert.equal(owner,'me');assert.equal(id,'peer');return {encryptedContent:'sealed',metadata:{iv:'sample'}};}}},
  {navigator:online,document:{hidden:false}});
 const send=()=>api.dispatch('me',()=>true,()=>{});
 const job={chat:'room',owner:'me',peer:'peer',text:'original message',time:Date.now()-100,kind:'text',label:'Peer'};
 return {store,sent,online,account,peers,notes,api,send,job};
}
test('offline messages wait for connection, recheck the recipient and use encrypted delivery once',async()=>{
 const {api,online,job,sent,send}=harness();
 online.onLine=false;
 await api.schedule(job);await send();assert.equal(sent.length,0);
 const [pending]=await api.jobs('me');
 online.onLine=true;await send();await send();
 assert.equal(sent.length,1);assert.equal(sent[0].id,pending.id);
 assert.equal(sent[0].is_encrypted,true);assert.equal(sent[0].content,'sealed');
 assert.equal((await api.jobs('me')).length,0);
 await api.deliver(pending);
 assert.equal(sent.length,1);
});
test('a changed login or changed direct membership blocks sending, including missing recipient',async()=>{
 const {account,api,peers,job,sent}=harness();
 account.id='different';await assert.rejects(api.deliver(job),/original account/);
 account.id='me';await assert.rejects(api.deliver({...job,peer:undefined}),/members changed/);
 peers[1]='someone else';await assert.rejects(api.deliver(job),/members changed/);
 assert.equal(sent.length,0);
});
test('scheduled and cancelled items do not send early and reminders never become messages',async()=>{
 const {api,job,send,sent}=harness();
 await api.schedule({...job,time:Date.now()+3600000});await send();
 const [item]=await api.jobs('me');assert.ok(item);
 await api.manage(item,'cancel');
 await api.schedule({...job,kind:'reminder'});await send();
 assert.equal((await api.jobs('me')).length,0);
 assert.equal(sent.length,0);
});
test('drafts and notes are encrypted and scoped. Sign-out removes drafts and queued jobs',async()=>{
 const {notes,job,api,store}=harness();
 await notes.writeNote('me','draft:room:','sensitive draft');
 await notes.writeNote('me','pdf:1',{note:'keep this'});
 await api.schedule(job);
 assert.equal(await notes.readNote('me','draft:room:'),'sensitive draft');
 assert.equal(await notes.readNote('other','draft:room:'),undefined);
 assert.equal(store.get('me:key').extractable,false);
 assert.equal(Buffer.from(store.get('me:draft:room:').data).includes('sensitive draft'),false);
 await notes.forgetPending('me');notes.startNotes('me');
 assert.equal((await api.jobs('me')).length,0);
 assert.equal(await notes.readNote('me','draft:room:'),undefined);
 assert.equal((await notes.readNote('me','pdf:1')).note,'keep this');
});
test('a PDF highlight returns to the same coordinates after rotation',()=>{
 const {rotateBox}=compile('hooks/usePdfNotes');
 const b={x:10,y:23,w:28,h:8};
 for(const angle of [0,90,180,270])assert.equal(JSON.stringify(rotateBox(rotateBox(b,angle),-angle)),JSON.stringify(b));
});

test('a lost server acknowledgement reuses its encrypted outbox ID without delivering twice',async()=>{
 const {api,job,send,sent}=harness();
 const result=await api.submitText(job,undefined,async id=>{
   await api.deliver({...job,id});
   throw Object.assign(Error('Failed to fetch'),{status:0});
 });
 assert.equal(result,'queued');
 assert.equal((await api.jobs('me'))[0].id,sent[0].id);
 await send();
 assert.equal(sent.length,1);
 assert.equal((await api.jobs('me')).length,0);
});
test('messages resume in order with a single delivery per job even on two wakeups',async()=>{
 const {api,job,online,send,sent}=harness();
 online.onLine=false;
 const unexpected=()=>assert.fail('should queue');
 assert.equal(await api.submitText(job,undefined,unexpected),'queued');
 online.onLine=true;
 assert.equal(await api.submitText({...job,text:'second'},undefined,unexpected),'queued');
 const ids=Array.from(await api.jobs('me'),j=>j.id);
 await new Promise(resolve=>setTimeout(resolve,6));
 await Promise.all([send(),send()]);
 assert.deepEqual(sent.map(m=>m.id),ids);
});
test('forbidden sends keep the draft, never replay, and cancelled offline jobs stay cancelled',async()=>{
 const {api,job,online,send,sent}=harness();
 await assert.rejects(api.submitText(job,undefined,async()=>{
   online.onLine=false;
   throw Object.assign(Error('denied'),{status:403});
 }),/denied/);
 assert.equal((await api.jobs('me')).length,0);
 await api.submitText(job,undefined,()=>assert.fail());
 await api.manage((await api.jobs('me'))[0],'cancel');
 online.onLine=true;await send();
 assert.equal(sent.length,0);
});
