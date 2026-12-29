import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function lib(name,imports={}){
  const code=ts.transpileModule(readFileSync(new URL('../src/lib/'+name+'.ts',import.meta.url),'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const api={};
  vm.runInNewContext(code,{exports:api,require:k=>imports[k]});
  return api;
}
const {applySeen,viewedPreview}=lib('readReceipt');
const {directLog,callTimeline}=lib('callHistory',{'./sessionNotice':lib('sessionNotice')});
const {recordingLength,audioTime}=lib('audioTime');
const at=(seconds)=>new Date(1700000000000+seconds*1000).toISOString();
const call={id:'a',started_by:'host',conversation_id:'room',started_at:at(0),ended_at:at(69),is_active:false,livestream_title:'Math'};
const announcement={id:'a',created_at:at(1),conversation_id:'room',sender_id:'host',message_type:'text',content:'🔴 Live Stream Started: "Math"'};

test('read state follows the opened preview even if the latest row is the reader’s reply',()=>{
  const last={id:'reply',sender_id:'me',created_at:at(4)};
  const chat={id:'room',unreadCount:4,lastMessage:last};
  const seen={room:viewedPreview(chat,last)};
  assert.equal(applySeen([chat],seen)[0].unreadCount,0);
  assert.equal(chat.unreadCount,4);
  const next={...chat,lastMessage:{id:'next',created_at:at(5)}};
  assert.equal(viewedPreview(next,last),null);
  assert.equal(applySeen([next],seen)[0].unreadCount,4);
  assert.equal(applySeen([{...chat,id:'other'}],seen)[0].unreadCount,4);
});
test('voice time shows long and forwarded recordings without an invented zero length',()=>{
  assert.equal(recordingLength('📤 Forwarded:\n🎤 Voice message (61:07)'),3667);
  assert.equal(recordingLength('Meeting (12:34)'),0);
  assert.equal(audioTime(3667,true),'1:01:07');
  assert.equal(audioTime(0),'0:00');
  for(const unknown of [0,NaN,Infinity])assert.equal(audioTime(unknown,true),'–:––');
});
test('direct history measures time together and distinguishes missed and unanswered calls',()=>{
  const host={user_id:'host',joined_at:at(1),left_at:at(66)};
  const peer={user_id:'peer',joined_at:at(13),left_at:null};
  const connected={...call,call_participants:[host,peer]};
  assert.equal(directLog(connected,'peer').detail,'53s');
  assert.equal(directLog(connected,'host').label,'Outgoing call');
  assert.equal(directLog({...call,call_participants:[host]},'peer').label,'Missed call');
  assert.equal(directLog({...call,call_participants:[host]},'host').label,'Unanswered call');
  assert.equal(callTimeline([], [connected],'host',true,false).length,1);
  assert.equal(callTimeline([], [connected],'host',true,false,at(70)).length,0);
});
test('livestream history retains the start and displays the end after intervening messages',()=>{
  const middle={...announcement,id:'note',content:'notes',created_at:at(20)};
  const rows=callTimeline([announcement,middle],[call],'host',false,false);
  assert.equal(rows[0],announcement);
  assert.equal(rows[1],middle);
  assert.equal(rows[2].label,'Livestream ended');
  assert.equal(rows[2].detail,'1m 09s');
  assert.equal(rows[2].created_at,call.ended_at);
  const oldEnd={...middle,id:'old',content:'⚫ Live Stream Ended: "Math"',created_at:at(69)};
  assert.equal(callTimeline([announcement,oldEnd],[call],'host',false,false).length,2);
  assert.equal(callTimeline([announcement],[{...call,is_active:true}],'host',false,false).length,1);
  assert.equal(callTimeline([announcement],[{...call,conversation_id:'other'}],'host',false,false).length,1);
});
