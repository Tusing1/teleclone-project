import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import worker from '../diagnostics/worker.mjs';
import {DatabaseSync} from 'node:sqlite';

test('diagnostics accepts enumerated summaries only and purges expired counts',async()=>{
 const db=new DatabaseSync(':memory:');db.exec(readFileSync('diagnostics/schema.sql','utf8'));
 let allowed=true;
 const env={RATE:{limit:async()=>({success:allowed})},HEALTH:{prepare:sql=>({bind:(...args)=>({run:()=>db.prepare(sql).run(...args)}),run:()=>db.prepare(sql).run()})}};
 const origin='https://localhost';
 const event={kind:'render',platform:'android',version:'2.0.0'};
 const send=async(data=event,source=origin,extra='')=>{
   const body=JSON.stringify(data);
   const r=await worker.fetch(new Request('https://example.invalid/count'+extra,{method:'POST',body,headers:{Origin:source,'Content-Type':'application/json','Content-Length':String(body.length)}}),env);
   return r.status;
 };
 assert.equal(await send(),204);assert.equal(await send(),204);
 assert.equal(await send({...event,stack:'private'}),400);
 assert.equal(await send({...event,kind:'someone@example.org'}),400);
 assert.equal(await send({...event,kind:'android-anr',platform:'web'}),400);
 assert.equal(await send(event,'https://unrelated.invalid'),404);
 assert.equal(await send(event,origin,'?user=123'),404);
 allowed=false;assert.equal(await send(),429);
 const row=db.prepare('select * from daily').get();
 assert.equal(row.total,2);assert.deepEqual(Object.keys(row),['day','version','platform','kind','total']);
 db.exec("update daily set day=date('now','-30 days')");
 await worker.scheduled({},env);assert.equal(db.prepare('select * from daily').all().length,0);db.close();
});
test('no event data leaves the device until opt in, no retroactive or private content, one report per category per launch',async()=>{
 const exported={},store=new Map(),sent=[],target=new EventTarget();
 const code=ts.transpileModule(readFileSync('src/lib/diagnostics.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 vm.runInNewContext(code,{exports:exported,require:()=>({Capacitor:{getPlatform:()=> 'web'}}),window:target,
   localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},navigator:{onLine:true},
   Event,setTimeout,clearTimeout,AbortController,fetch:async(url,opts)=>{sent.push(opts);return new Response()}});
 exported.monitor();exported.monitor();
 exported.reportIssue('startup');assert.equal(sent.length,0);
 exported.setSharing(true);assert.equal(sent.length,0);
 exported.reportIssue('private content');const event=new Event('unhandledrejection');event.reason='token and private URL';
 target.dispatchEvent(event);target.dispatchEvent(event);
 assert.equal(sent.length,1);assert.equal(sent[0].credentials,'omit');assert.equal(sent[0].referrerPolicy,'no-referrer');
 assert.deepEqual(JSON.parse(sent[0].body),{platform:'web',version:'2.1.0',kind:'promise'});
 assert.ok(!JSON.stringify([...store]).includes('private'));
 exported.setSharing(false);exported.reportIssue('render');assert.equal(sent.length,1);
 assert.equal(exported.diagnostics().length,3);exported.clearReports();assert.equal(exported.diagnostics().length,0);
});
