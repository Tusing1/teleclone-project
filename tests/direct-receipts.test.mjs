import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
import vm from 'node:vm';
import ts from 'typescript';

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
function load(path, env = {}) {
  const api = {};
  const code = ts.transpileModule(source(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    fileName: path
  }).outputText;
  vm.runInNewContext(code, { exports: api, require: createRequire(import.meta.url), ...env });
  return api;
}

test('single sent and double read ticks differ by shape, color and accessible label', () => {
  const { DeliveryTicks } = load('src/components/chat/DeliveryTicks.tsx');
  const sent = renderToStaticMarkup(DeliveryTicks({read:false}));
  const read = renderToStaticMarkup(DeliveryTicks({read:true}));
  assert.match(sent, /aria-label="Sent"/);
  assert.doesNotMatch(sent, /lucide-check-check|text-emerald/);
  assert.match(read, /aria-label="Read"/);
  assert.match(read, /lucide-check-check/);
  assert.match(read, /text-emerald/);
});

test('only visible, readable incoming bubbles qualify, including oversized messages', () => {
  const hit = {};
  let obscured = false;
  const window = {innerHeight:700};
  const document = {elementFromPoint: () => obscured ? {} : hit};
  const { needsReceipt, visibleBubble } = load('src/lib/readReceipt.ts', { window, document });
  const incoming = {sender_id:'peer',message_type:'text'};
  assert.equal(needsReceipt(incoming,'me'),true);
  for (const attr of [{sender_id:'me'}, {is_read:true}, {message_type:'system'}, {is_encrypted:true}]) {
    assert.equal(needsReceipt({...incoming,...attr},'me'),false);
  }
  assert.equal(needsReceipt({...incoming,is_encrypted:true,decrypted:true},'me'),true);
  const viewport = {top:100,bottom:600,height:500};
  const check = (top, bottom) => visibleBubble({
    getBoundingClientRect: () => ({top,bottom,height:bottom-top,left:10,width:120}),
    contains: el => el===hit
  }, viewport);
  assert.equal(check(80,102),false);
  assert.equal(check(580,650),false);
  assert.equal(check(170,220),true);
  assert.equal(check(120,1150),true);
  obscured = true;
  assert.equal(check(170,220),false);
});

test('foreground viewing batches visible messages and cancels on background, unmount or offline', async () => {
  const calls = [];
  let cleanup, timer, report;
  const window = Object.assign(new EventTarget(), {innerHeight:600});
  const navigator = {onLine:true};
  const bubble = {
    contains: el => el===bubble,
    getBoundingClientRect: () => ({top:20,bottom:70,height:50,left:0,width:100})
  };
  const document = Object.assign(new EventTarget(), {
    visibilityState:'visible',
    elementFromPoint: () => bubble,
    getElementById: id => ({querySelector: () => id==='message-first' ? bubble : null})
  });
  const scroller = Object.assign(new EventTarget(), {
    isConnected:true,contains: el => el===bubble,
    getBoundingClientRect: () => ({top:0,bottom:600,height:600})
  });
  class IntersectionObserver {
    constructor(callback){ report = () => callback([{target:bubble,isIntersecting:true}]); }
    observe(){}
    disconnect(){}
  }
  window.IntersectionObserver = IntersectionObserver;
  const imports = {
    react:{useEffect: fn => { cleanup=fn(); }},
    '@/lib/readReceipt':load('src/lib/readReceipt.ts',{window,document}),
    '@/integrations/supabase/client':{supabase:{rpc:async(name,args) => {
      calls.push([name,...args.ids]);
      return {error:null};
    }}}
  };
  const { useDirectReceipts } = load('src/hooks/useDirectReceipts.ts',{
    window, document, navigator, IntersectionObserver, require: key => imports[key],
    setTimeout: fn => { timer=fn; return 1; },clearTimeout: () => { timer=undefined; }
  });
  const rows = ['first','offscreen'].map(id=>({id,sender_id:'peer',message_type:'text'}));
  useDirectReceipts({current:scroller},rows,undefined);
  assert.equal(report,undefined);
  useDirectReceipts({current:scroller},rows,'me');
  report();
  assert.ok(timer);
  document.visibilityState='hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timer,undefined);
  document.visibilityState='visible';
  document.dispatchEvent(new Event('visibilitychange'));
  navigator.onLine=false;
  await timer();
  assert.deepEqual(calls,[]);
  navigator.onLine=true;
  window.dispatchEvent(new Event('focus'));
  await timer();
  window.dispatchEvent(new Event('focus'));
  await timer();
  assert.deepEqual(calls,[['study_read_direct_messages','first']]);
  cleanup();
  report();
  assert.equal(timer,undefined);
});

test('only the active other direct member can acknowledge specific, still-visible messages', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const [sender,peer,stranger,direct,group,channel,extra,legacy] = Array.from({length:8},randomUUID);
  const previous = source('drizzle/migrations/0000_selected_security_access_and_integrity.sql');
  const guard = source('supabase/migrations/20261229053500_studygram_moderation_integrity.sql');
  await db.exec(`
    create role anon; create role authenticated; create schema auth; create schema study_privacy;
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
    create table public.conversations(id uuid primary key,type text,linked_discussion_id uuid);
    create table public.conversation_participants(conversation_id uuid,user_id uuid);
    create table public.channel_banned_users(conversation_id uuid,user_id uuid);
    create table public.study_blocks(user_id uuid,blocked_id uuid);
    create table study_privacy.inbox_state(owner_id uuid,chat_id uuid,cleared_at timestamptz);
    create table public.messages(id uuid primary key default gen_random_uuid(),sender_id uuid,conversation_id uuid,
      message_type text,content text,created_at timestamptz,is_read boolean default false);
    grant select,update on public.messages to authenticated;
    alter table public.messages enable row level security;
    create policy own_update on public.messages to authenticated using(sender_id=auth.uid());
    ${previous.slice(previous.indexOf('CREATE OR REPLACE FUNCTION public.security_member'),previous.indexOf('CREATE OR REPLACE FUNCTION public.is_conversation_member'))}
    ${guard.slice(guard.indexOf('create function study_privacy.guard_read_flag'),guard.lastIndexOf('commit;'))}
  `);
  await db.exec(source('supabase/migrations/20261229124500_studygram_direct_receipts.sql'));
  const q = async (sql,...values) => (await db.query(sql, values)).rows;
  const as = id => db.exec(`reset role;set role authenticated;set app.uid='${id}'`);
  const report = ids => q('select public.study_read_direct_messages($1::uuid[])',ids);
  const admin = sql => db.exec('reset role;' + sql);
  const read = async () => {
    await admin('');
    return (await q('select content from public.messages where is_read order by content')).map(row => row.content);
  };
  const fixture = new Map();
  for (const [chat,type] of [[direct,'direct'],[group,'group'],[channel,'channel'],[extra,'direct'],[legacy,'direct']]) {
    await q('insert into conversations values($1,$2)',chat,type);
    await q('insert into conversation_participants values($1,$2),($1,$3)',chat,sender,peer);
  }
  await q('insert into conversation_participants values($1,$2)',extra,stranger);
  for (const [text,chat] of [['visible',direct],['later',direct],['old',direct],['system',direct],
      ['group',group],['channel',channel],['extra',extra],['legacy',legacy]]) {
    const [row] = await q(`insert into messages(sender_id,conversation_id,message_type,content,created_at)
      values ($1,$2,$3,$4,$5) returning id`,sender,chat,text==='system'?'system':'text',text,text==='old'?'2020-01-01':'2025-01-01');
    fixture.set(text,row.id);
  }
  const ids = [...fixture.values()].filter(id => id!==fixture.get('later'));
  await q("insert into study_privacy.inbox_state values($1,$2,'2020-01-01')",peer,direct);
  await db.exec('set role anon');
  await assert.rejects(report(ids),e => e.code==='42501');
  await as(sender);
  await q('update messages set is_read=true');
  await report(ids);
  await as(stranger);
  await report(ids);
  assert.deepEqual(await read(),[]);
  await as(peer);
  await assert.rejects(report(Array(81).fill(ids[0])),e=>e.code==='22023');
  await report([...ids,ids[0],randomUUID()]);
  await report(ids);
  assert.deepEqual(await read(),['legacy','visible']);
  const later = [fixture.get('later')];
  for (const [from,to] of [[peer,sender],[sender,peer]]) {
    await q('insert into study_blocks values($1,$2)',from,to);
    await as(peer);
    await report(later);
    assert.deepEqual(await read(),['legacy','visible']);
    await q('delete from study_blocks');
  }
  await q('insert into channel_banned_users values($1,$2)',direct,peer);
  await as(peer);
  await report(later);
  assert.deepEqual(await read(),['legacy','visible']);
  await q('delete from channel_banned_users');
  await as(peer);
  await report(later);
  await as(sender);
  await q('update messages set is_read=false');
  assert.deepEqual(await read(),['later','legacy','visible']);
});
