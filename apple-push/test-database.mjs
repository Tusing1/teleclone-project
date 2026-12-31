// Run with the repository version of @electric-sql/pglite. Only synthetic local data and a stub for pg_net.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
const db=new PGlite();
const q=async sql=>(await db.query(sql)).rows;
const run=async sql=>{try{await db.exec(sql)}catch(e){console.error(e.message,e.position,e.where);process.exit(1)}};
const [a,b,c,chat,msg,call,dev]=Array.from({length:7},randomUUID.bind(null,{}));
const proof='t'.repeat(64),digest=createHash('sha256').update(proof).digest('hex');
const migration=file=>readFileSync('supabase/migrations/'+file,'utf8');
await run(`create role anon;create role authenticated;create schema auth; create schema net;
create table auth.users(id uuid primary key);
insert into auth.users values('${a}'),('${b}'),('${c}');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
grant usage on schema auth to authenticated;
create table public.conversations(id uuid primary key,type text);
create table public.conversation_participants(user_id uuid,conversation_id uuid);
create table public.calls(id uuid,started_by uuid,conversation_id uuid,is_active boolean);
create table public.messages(id uuid,sender_id uuid,conversation_id uuid,message_type text);
create table public.user_encryption_keys(user_id uuid);
create table public.interest_categories(name text);
alter table public.user_encryption_keys enable row level security;
alter table public.interest_categories enable row level security;
create policy "Authenticated users can read public keys" on public.user_encryption_keys for select to authenticated using(true);
create policy "Anyone can view interest categories" on public.interest_categories for select using(true);
insert into public.interest_categories values('Math');
insert into public.user_encryption_keys values('${a}'),('${b}'),('${c}');
create function public.is_conversation_member(uuid,uuid) returns boolean language sql as $$select exists(select 1 from public.conversation_participants where user_id=$1 and conversation_id=$2)$$;
grant select on all tables in schema public to authenticated,anon;
grant insert,update on public.messages,public.calls to authenticated;
create table net.outbox(body jsonb);
create function net.http_post(url text,body jsonb,timeout_milliseconds int) returns bigint language plpgsql as $$
begin insert into net.outbox values(body);return 1;end$$;
insert into public.conversations values('${chat}','direct');
insert into public.conversation_participants values('${a}','${chat}'),('${b}','${chat}');`);
await run(migration('20261228035748_android_delivery_and_safety.sql').replace(/create extension.*;/i,'').replace(/[a-f0-9]{64}/,digest));
const member=readFileSync('drizzle/migrations/0000_selected_security_access_and_integrity.sql','utf8');
await run('create role service_role; alter table conversations add column linked_discussion_id uuid; create table channel_banned_users(user_id uuid, conversation_id uuid);');
await run(member.slice(member.indexOf('CREATE OR REPLACE FUNCTION public.security_member('),member.indexOf('CREATE OR REPLACE FUNCTION public.is_conversation_member(')));
await run(migration('20261229150000_studygram_active_delivery.sql').replace(/[a-f0-9]{64}/,digest));
const login=id=>run(`reset role;set role authenticated;set app.uid='${id}';`);
await run("alter table public.calls add column call_type text default 'voice',add column started_at timestamptz default now()");
const binding=randomUUID();
await run(readFileSync('apple-push/staged.sql','utf8'));
const register=(user=b,key=binding)=>`select apple_register('${dev}','${user}','${key}',repeat('a',64),'sandbox')`;
const message=`insert into messages values('${msg}','${a}','${chat}','text')`;
const start=`insert into calls values('${call}','${a}','${chat}',true)`;
async function ticket(expected=1){
 await run('reset role');
 const list=await q('delete from net.outbox returning body');
 assert.equal(list.length,expected);
 if(!expected)return;
 assert.deepEqual(Object.keys(list[0].body),['delivery']);
 await run("set role anon;set app.uid=''");
 return list[0].body.delivery;
}
const claim=async(id,secret=proof)=>(await q(`select apple_claim('${id}','${secret}') as items`))[0].items;
await login(b);
await assert.rejects(q(register()));
await run(`reset role;insert into study_apple.sender(endpoint,digest) values('https://sample.invalid/deliver','${digest}')`);
await login(b);
await assert.rejects(q(register(a)));
await q(register());await q(register());
const voip=(val='c'.repeat(64),key=binding)=>`select apple_voip('${dev}','${b}','${key}','${val}')`;
await assert.rejects(q(voip('bad')));
await assert.rejects(q(voip('c'.repeat(64),randomUUID())));
await login(a);await assert.rejects(q(voip()));
await login(b);await q(voip());await q(register());
await run('reset role');
const registration=(await q('select registration from study_apple.devices'))[0].registration;
await login(b);
await assert.rejects(q('select * from study_apple.devices'));
await assert.rejects(q('select * from study_apple.sender'));
await login(a);await run(message);
const first=await ticket();
await assert.rejects(q(register()));
await assert.rejects(claim(first,'u'.repeat(64)));
const [notice]=await claim(first);
assert.equal(notice.registration,registration);
assert.equal(notice.binding,binding);
assert.equal(notice.kind,'message');
assert.equal(notice.voip,null);
assert.equal(notice.direct,false);
assert.equal(notice.token,'a'.repeat(64));
assert.equal(notice.environment,'sandbox');
assert(!('account' in notice || 'installation' in notice));
assert.deepEqual(await claim(first),[]);
const mute=ms=>`select apple_mute('${dev}','${b}',array['${chat}'::uuid],${ms})`;
await login(a);await run(message);const waiting=await ticket();
await login(b);await q(mute(Date.now()+200000));
await run('reset role;set role anon');
assert.deepEqual(await claim(waiting),[]);
await login(a);await run(message);await ticket(0);
await login(b);await q(`select apple_disable('${dev}')`);await q(register());await q(voip());
await login(a);await run(message);await ticket(0);
for(const kind of ['direct','channel','group','video','expired','disabled']){
 await run(`reset role;delete from calls;update conversations set type='${['group','channel'].includes(kind)?kind:'direct'}'`);
 if(kind==='disabled'){await login(b);await q(voip(''));}
 await login(a);await run(start);
 const key=await ticket();
 if(kind==='video')await run("reset role;update calls set call_type='video';set role anon");
 if(kind==='expired')await run("reset role;update calls set started_at=now()-interval '1 minute';set role anon");
 const [invite]=await claim(key);
 assert.equal(invite.voip,kind==='direct'?'c'.repeat(64):null,kind);
}
await run('reset role;delete from calls');
await login(b);await q(voip());
await login(a);await run(start);const late=await ticket();
await login(b);await run('update calls set is_active=false');
const [end]=await claim(await ticket());assert.equal(end.kind,'ended');assert.equal(end.voip,null);
assert.deepEqual(await claim(late),[]);
await login(b);await q(mute(0));
for (const [deny,restore] of [
 [`insert into channel_banned_users values('${b}','${chat}')`,'delete from channel_banned_users'],
 [`insert into study_blocks(user_id,blocked_id) values('${b}','${a}')`,'delete from study_blocks'],
 [`delete from conversation_participants where user_id='${b}'`,`insert into conversation_participants values('${b}','${chat}')`],
 ["update study_apple.pending set expires=now()-interval '2 seconds'",'select 1']
]){
 await login(a);await run(message);
 const id=await ticket();
 await run('reset role;'+deny+';set role anon');
 assert.deepEqual(await claim(id),[]);
 await run('reset role;'+restore);
}
await login(a);await run(message);
const previous=await ticket();
await login(c);await assert.rejects(q(register(c,binding)));
await q(register(c,randomUUID()));
await run('reset role');assert.equal((await q('select voip from study_apple.devices'))[0].voip,null);
await login(b);await q(register(b,binding)); // Reusing a binding must not restore old tickets.
await run('reset role;set role anon');
assert.deepEqual(await claim(previous),[]);
await login(b);await q(register(b,randomUUID()));
await run('reset role;drop function net.http_post(text,jsonb,int)');
await login(a);await run(message);
await login(b);await q(`select apple_disable('${dev}')`);
await run('reset role');
assert.deepEqual(await q('select * from study_apple.devices'),[]);
await db.close();
console.log('Passed isolated Apple registration, chat access, mutes, call expiry, outage, account change and opt-out checks');
