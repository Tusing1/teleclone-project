import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { webcrypto } from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';

const path = name => new URL('../worker/' + name, import.meta.url);
const source = ts.transpileModule(readFileSync(path('index.ts'),'utf8'), {
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},
}).outputText;

function classroom() {
  let now = 1_800_000_000;
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(path('mail-quota.sql'),'utf8'));
  db.function('unixepoch', () => now);
  const quota = {
    prepare(sql) {
      const stmt=db.prepare(sql);
      return {run:()=>stmt.run(),bind:value=>({run:()=>stmt.run({'?1':value})})};
    },
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const results=statements.map(s=>({meta:s.run()}));
        db.exec('COMMIT');
        return results;
      } catch(error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const module={exports:{}},calls=[];
  vm.runInNewContext(source,{
    module,exports:module.exports,require:()=>({}),URL,Request,Response,AbortSignal,TextEncoder,crypto:webcrypto,
    fetch:async (_url,options)=>{calls.push(JSON.parse(options.body).email);return new Response(null,{status:202})},
  });
  // Different Cloudflare locations may all pass their local checks. Exercise
  // the final shared cap with a single transaction per request, no SMTP.
  const allow={limit:async()=>({success:true})};
  const env={MAIL_QUOTA:quota,TITAN_GATE:'fictional-test-only',RESET_NETWORK:allow,RESET_EMAIL:allow,RESET_ALL:allow};
  async function send(id) {
    const origin='https://studdybuddyapp.com';
    const body=JSON.stringify({email:'test'+id+'@example.invalid'});
    const req=new Request(origin+'/api/request-code',{method:'POST',body,headers:{
      'Content-Type':'application/json','Content-Length':String(body.length),'CF-Connecting-IP':'192.0.2.1',Origin:origin,
    }});
    return (await module.exports.default.fetch(req,env,{waitUntil:()=>{}})).status;
  }
  return {send,calls,db,advance(seconds){now+=seconds}};
}

test('300 simultaneous students share a bounded burst without queued late resets',async()=>{
  const {send,calls,db}=classroom();
  const results=await Promise.all(Array.from({length:300},(_,i)=>send(i)));
  assert.equal(results.filter(r=>r===202).length,12);
  assert.equal(results.filter(r=>r===429).length,288);
  assert.equal(calls.length,12);
  const rows=db.prepare('SELECT * FROM reset_attempts').all();
  assert.equal(rows.length,12);
  for (const row of rows) {
    assert.deepEqual(Object.keys(row),['requested_at','recipient']);
    assert.match(row.recipient,/^[a-f0-9]{64}$/);
  }
  db.close();
});

test('300 students in staggered cohorts respect sliding hourly and daily caps',async()=>{
  const {send,advance,calls,db}=classroom();
  for(let h=0;h<6;h++){
    for(let i=0;i<50;i++) {
      assert.equal(await send(h*50+i),202);
      if(i%10===9)advance(60);
    }
    assert.equal(await send(888),429);
    advance(3300);
  }
  assert.equal(calls.length,300);
  assert.equal(new Set(calls).size,300);
  assert.equal(await send(301),429);
  advance(18*3600-1);
  assert.equal(await send(301),429);
  advance(1);
  assert.equal(await send(301),202);
  assert.equal(db.prepare('SELECT count(*) AS n FROM reset_attempts').get().n,291);
  db.close();
});

test('repeated requests are bounded across network changes and do not block classmates',async()=>{
  const {send,advance,calls,db}=classroom();
  assert.equal(await send(1),202);
  assert.equal(await send(1),429);
  for (let n=0;n<2;n++){advance(60);assert.equal(await send(1),202)}
  advance(60);
  assert.equal(await send(1),429);
  assert.equal(await send(2),202);
  advance(3600);
  for (let n=0;n<3;n++){advance(60);assert.equal(await send(1),202)}
  advance(3600);
  assert.equal(await send(1),429);
  assert.equal(calls.length,7);
  db.close();
});
