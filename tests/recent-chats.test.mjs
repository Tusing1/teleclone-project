import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';

function harness(){
 const records=new Map(),prefs=new Map();
 const idb={createStore:()=>records, keys:async()=>[...records.keys()],
  update:async(k,f)=>records.set(k,f(records.get(k))),
  get:async k=>records.get(k),set:async(k,v)=>records.set(k,v),delMany:async keys=>keys.forEach(k=>records.delete(k))};
 const exports={};
 vm.runInNewContext(ts.transpileModule(readFileSync('src/lib/recentChats.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{
  require:name=>{assert.equal(name,'idb-keyval');return idb;},exports,
  crypto:webcrypto,TextDecoder,TextEncoder,Event,window:{dispatchEvent(){}},
  localStorage:{getItem:k=>prefs.get(k)??null,setItem:(k,v)=>prefs.set(k,v),removeItem:k=>prefs.delete(k)}
 });
 return {cache:exports,records,prefs};
}
const row={id:'m',content:'Anatomy notes',is_encrypted:true,sender:{username:'student',phone_number:'never cache',bio:'private',study_details:{}}};
const chat={id:'c',type:'channel',participants:[{user_id:'a',profile:row.sender}],lastMessage:row};
test('recent screens reopen for their owner only and carry no extra profile fields', async()=>{
 const {cache:c,records,prefs}=harness();
 c.rememberScreen('a','c');
 assert.equal(c.lastScreen('a'),'c');
 assert.equal(c.lastScreen('b'),null);
 await c.saveInbox('a',[chat,{...chat,id:'h',hidden:true}]);
 const slot=c.threadKey('c');
 await c.saveRoom('a',slot,Array.from({length:80},(_,i)=>({...row,id:String(i)})));
 const list=await c.readRecent('a','inbox');
 assert.equal(list.length,1);
 assert.equal(list[0].lastMessage.content,'🔒 Encrypted message');
 assert.equal(list[0].participants[0].profile.phone_number,undefined);
 const rows=await c.readRecent('a',slot);
 assert.equal(rows.length,60);
 assert.equal(rows[0].id,'20');
 assert.equal(rows[59].content,row.content);
 assert.equal(rows[59].sender.bio,undefined);
 assert.equal(records.get('a:key').extractable,false);
 assert.ok(!Buffer.from(records.get('a:'+slot).data).includes(row.content));
 assert.ok(!JSON.stringify([...prefs]).includes(row.content));
 assert.equal(await c.readRecent('b',slot),undefined);
 const record=records.get('a:'+slot);
 records.set('a:other',record);
 assert.equal(await c.readRecent('a','other'),undefined);
 record.saved=0;
 assert.equal(await c.readRecent('a',slot),undefined);
});
test('cleared, removed and hidden conversations cannot reappear from the local cache',async()=>{
 const {cache:c}=harness();
 const cut='2026-12-28T11:22:33Z';
 const slot=c.threadKey('c',cut);
 const reply=c.threadKey('c',cut,'reply');
 await c.saveInbox('a',[chat]);
 await c.saveRoom('a',c.threadKey('c'),[row]);
 await c.saveInbox('a',[{...chat,cleared_at:cut}]);
 assert.equal(await c.readRecent('a',c.threadKey('c')),undefined);
 await c.saveRoom('a',slot,[row]);
 await c.saveRoom('a',reply,[row]);
 await c.saveInbox('a',[{...chat,cleared_at:cut}]);
 assert.equal((await c.readRecent('a',reply)).length,1);
 c.rememberScreen('a','c');
 await c.forgetRoom('a','c');
 assert.equal(c.lastScreen('a'),null);
 assert.equal(await c.readRecent('a',slot),undefined);
 assert.equal(await c.readRecent('a',reply),undefined);
 assert.equal((await c.readRecent('a','inbox')).length,0);
 await c.saveRoom('a',slot,[row]);
 await c.saveInbox('a',[]);
 assert.equal(await c.readRecent('a',slot),undefined);
});
test('turning off storage and logout cancel pending saves and preserve other accounts',async()=>{
 const {cache:c,records}=harness();
 await c.saveRoom('b','room:b::',[row]);
 for(let i=0;i<22;i++) await c.saveRoom('a',c.threadKey('room'+i),[row]);
 assert.equal([...records.keys()].filter(k=>k.startsWith('a:room:')).length,20);
 c.rememberScreen('a','c');
 const save=c.saveRoom('a','room:late::',[row]);
 await c.setRecentEnabled('a',false);
 await save;
 assert.equal(c.lastScreen('a'),null);
 assert.equal(c.recentEnabled('a'),false);
 assert.equal([...records.keys()].some(k=>k.startsWith('a:')),false);
 assert.equal((await c.readRecent('b','room:b::')).length,1);
 await c.setRecentEnabled('a',true);
 await c.saveRoom('a','room:late::',[row]);
 await c.clearRecent('a');
 await c.saveRoom('a','room:late::',[row]);
 assert.equal(records.has('a:key'),false);
});
