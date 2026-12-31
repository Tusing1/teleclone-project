import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(path,mocks={}){
 const source=readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
 const exports={};
 const js=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 vm.runInNewContext(js,{exports,require:k=>mocks[k]??{},localStorage:{getItem:()=>null,setItem(){}},console});
 return exports;
}
test('a nested comment references the exact original without copying the body',()=>{
 const {composeReply,findReply,legacyQuote,replyTarget}=load('lib/replyContext.ts');
 const original={id:'A',sender:{username:'Alex'},conversation_id:'G',reply_to_message_id:null,reply_to_channel_message_id:'P',content:'Original'};
 const rows=new Map([['A',original]]);
 const reply={...original,id:'B',reply_to_message_id:'A'};
 assert.equal(replyTarget(original),'A');
 assert.equal(composeReply('  answer ',original),'answer');
 assert.equal(findReply(reply,rows),original);
 assert.equal(findReply({...reply,conversation_id:'other'},rows),undefined);
 assert.equal(findReply({...reply,reply_to_channel_message_id:'other'},rows),undefined);
 for(const text of ['> Alex: Original\n\nanswer','↪ Alex: Original\nanswer']){
    assert.equal(legacyQuote(text).body,'answer');
    assert.equal(legacyQuote(text).text,'Original');
 }
 assert.equal(legacyQuote('> regular text'),null);
});
test('Medical Match deals six complete pairs without reusing cards',()=>{
 const {deal,isPair,cardText}=load('lib/medicalMatch.ts');
 for(let n=0;n<50;n++){
   const cards=deal();
   assert.equal(new Set(cards.map(cardText)).size,12);
   for(const id of cards)assert.equal(cards.filter(c=>isPair(c,id)).length,1);
 }
});
test('quiet teaching preset leaves direct call and echo settings intact',()=>{
 const {getCallPreferences,updateCallPreference}=load('hooks/useCallPreferences.ts');
 const normal=getCallPreferences();
 updateCallPreference('quietHost',true);
 assert.equal(getCallPreferences(true).noiseSuppression,false);
 assert.equal(getCallPreferences(true).autoGainControl,false);
 assert.equal(getCallPreferences(true).echoCancellation,normal.echoCancellation);
 assert.equal(getCallPreferences(true).sampleRate.ideal,48000);
 assert.equal(getCallPreferences(true).channelCount.ideal,1);
 assert.equal(getCallPreferences(true,true,true).echoCancellation,false);
 assert.equal(getCallPreferences(true).echoCancellation,true);
 updateCallPreference('headphones',true);
 assert.equal(getCallPreferences(true).echoCancellation,false);
 assert.equal(getCallPreferences(true,true,false).echoCancellation,true);
 updateCallPreference('quietHost',false);
 assert.deepEqual(getCallPreferences(true),normal);
 assert.deepEqual(getCallPreferences(),normal);
});
test('a tap selects its own comment and correct channel and refuses stale or wrong-account events',async()=>{
 const nav=[],errors=[],effects=[];
 const messages=[1,2,3].flatMap(n=>[
  {id:'C'+n,reply_to_channel_message_id:'P'+n,conversation_id:'discussion'},
  {id:'P'+n,conversation_id:'channel'}
 ]);
 const fake={messages,conversation_participants:[{user_id:'me',conversation_id:'discussion'}],
   conversations:[{id:'channel',type:'channel',linked_discussion_id:'discussion'}]};
 const supabase={from(name){
  let rows=fake[name];
  return {select(){return this},eq(key,value){rows=rows.filter(row=>row[key]===value);return this},
   async maybeSingle(){return {data:rows[0]||null}}};
 }};
 let event,onOpen;
 const device={consume:async()=>event,addListener:async(name,cb)=>{if(name==='open')onOpen=cb;return {remove(){}}}};
 const {AndroidEvents}=load('components/chat/AndroidEvents.tsx',{
  react:{useState:()=>[false,()=>{}],useEffect:fn=>effects.push(fn)},
  'react/jsx-runtime':{jsx:()=>null,jsxs:()=>null},'react-router-dom':{useNavigate:()=>((_,arg)=>nav.push(arg.state))},
  '@/hooks/useAuth':{useAuth:()=>({user:{id:'me'}})},'@/integrations/supabase/client':{supabase},
  '@/lib/android':{android:true,device,alerts:async()=>{}},sonner:{toast:{error:m=>errors.push(m)}}
 });
 AndroidEvents(); const cleanup=effects[0]();
 for(let i of [2,1,3]){
  event={owner:'me',chat:'discussion',message:'C'+i};await onOpen();
  const state=nav.at(-1);
  assert.equal(state.messageId,'C'+i);
  assert.equal(state.discussion.replyToMessage.id,'P'+i);
  assert.equal(state.discussion.parentChannel.id,'channel');
 }
 event.owner='other';await onOpen();
 event.owner='me';event.message='missing';await onOpen();
 event.message='C1';fake.conversations[0].linked_discussion_id='new-room';await onOpen();
 assert.equal(nav.length,3);assert.equal(errors.length,2);cleanup();
});
