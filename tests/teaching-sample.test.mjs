import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function fixture() {
  const log = [], timers = new Map(), exports = {};
  const doc = {hidden:false};
  const mic = {getTracks:()=>[{stop:()=>log.push('stopped')}]};
  const modules = {
    './callActivity': {hasActiveCall:()=>doc.call},
    '@/hooks/useCallPreferences': {getCallPreferences:(host,quiet)=>({host,quiet})},
    './microphoneCheck': {requestMicrophoneAccess:async (_,prefs)=>{log.push(prefs.quiet?'quiet':'standard');return mic;}},
    './recordingMixer': {
      createRecordingMixer:async (local, peers)=>{
        assert.equal(local,mic);
        assert.equal(peers.length,0);
        return {stream:mic,dispose:()=>log.push('closed')};
      },
      classroomRecorder:()=>({
        state:'inactive',
        start(){this.state='recording';log.push('start');},
        stop(){this.state='inactive';this.ondataavailable({data:new Blob(['sample'])});this.onstop();}
      }),
    },
  };
  const js=ts.transpileModule(readFileSync(new URL('../src/lib/teachingSample.ts',import.meta.url),'utf8'),
    {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  vm.runInNewContext(js,{exports,document:doc,navigator:{},Blob,require:key=>modules[key],
    setTimeout:(fn,ms)=>{timers.set(ms,fn);return ms;},clearTimeout:ms=>timers.delete(ms)});
  return {sample:exports.teachingSample,doc,timers,log};
}
test('both private teaching samples use only the local mic and release it at six seconds', async ()=>{
  for(const quiet of [false,true]){
    const {sample,log,timers}=fixture();
    const data=await sample(quiet,new AbortController().signal,()=>timers.get(6000)());
    assert.equal(await data.text(),'sample');
    assert.equal(log[0],quiet?'quiet':'standard');
    assert.ok(log.includes('stopped'));
    assert.equal(log.at(-1),'closed');
    assert.equal(timers.size,0);
  }
});
test('a busy call, hidden screen or cancellation cannot produce a teaching sample',async ()=>{
  const {sample,doc,log,timers}=fixture();
  const controller=new AbortController();
  for(const key of ['call','hidden']){
    doc[key]=true;
    assert.equal(await sample(false,controller.signal,assert.fail),undefined);
    doc[key]=false;
  }
  assert.equal(log.length,0);
  assert.equal(await sample(true,controller.signal,()=>controller.abort()),undefined);
  assert.ok(log.includes('stopped'));
  assert.equal(log.at(-1),'closed');
  assert.equal(timers.size,0);
});
test('leaving during microphone permission discards the late stream',async ()=>{
  const {sample,log}=fixture();
  const controller=new AbortController();
  const pending=sample(false,controller.signal,assert.fail);
  controller.abort();
  assert.equal(await pending,undefined);
  assert.deepEqual(log,['standard','stopped']);
});
