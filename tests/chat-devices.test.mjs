import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { randomUUID,webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';

test('public device keys are owner-managed and limited to existing direct contacts',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 const [a,b,c,r]=Array.from({length:4},()=>randomUUID());
 const run=s=>db.exec(s);
 const q=async(s,args=[]) => (await db.query(s,args)).rows;
 const login=id=>run("reset role;set app.uid='"+id+"';set role authenticated");
 const newKey=async()=>{
   const {publicKey}=await webcrypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveKey']);
   return JSON.stringify(await webcrypto.subtle.exportKey('jwk',publicKey));
 };
 await run(`create role anon;create role authenticated;create schema auth;create schema study_privacy;
 grant usage on schema study_privacy,auth to authenticated;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
 create table public.conversations(id uuid,type text);
 create table public.user_encryption_keys(user_id uuid unique,public_key text);
 create table public.conversation_participants(conversation_id uuid,user_id uuid);
 create table public.study_blocks(user_id uuid,blocked_id uuid);
 create function public.is_conversation_member(uuid,uuid) returns boolean language sql as $$
 select exists(select from public.conversation_participants where user_id=$1 and conversation_id=$2) $$;
 grant select on all tables in schema public to authenticated;
 insert into auth.users values('${a}'),('${b}'),('${c}');
 insert into conversations values('${r}','direct');
 insert into conversation_participants values('${r}','${a}'),('${r}','${b}');
 alter table public.user_encryption_keys enable row level security;
 create policy "Allowed keys" on public.user_encryption_keys for select to authenticated using(
   user_id=auth.uid() or exists(select from public.conversation_participants cp join public.conversations v on cp.conversation_id=v.id
    where v.type='direct' and cp.user_id=user_encryption_keys.user_id and public.is_conversation_member(auth.uid(),v.id))
 );`);
 const primary=await newKey(),device=await newKey();
 await q('insert into public.user_encryption_keys values ($1,$2),($3,$4)',[a,primary,b,await newKey()]);
 await run(readFileSync(new URL('../supabase/migrations/20261228154839_studygram_device_keys.sql',import.meta.url),'utf8'));
 const keys=()=>q('select * from study_chat_keys($1)',[a]);
 const add=(key,remove=false)=>q('select study_chat_device($1,$2,$3)',[key,primary,remove]);
 await run("set role anon");
 await assert.rejects(keys());
 await assert.rejects(add(device));
 await login(a);
 await assert.rejects(add(JSON.stringify({...JSON.parse(device),d:'private'})));
 await assert.rejects(q('delete from study_privacy.chat_devices'));
 await add(device);
 await add(device);
 assert.equal((await keys())[0].devices.length,1);
 await login(c);
 assert.equal((await keys()).length,0);
 assert.equal((await q('select * from study_privacy.chat_devices')).length,0);
 await assert.rejects(add(device));
 await login(b);
 await assert.rejects(add(device));
 assert.equal((await keys()).find(k=>k.user_id===a).devices.length,1);
 await login(a);
 await add(device,true);
 assert.equal((await keys())[0].devices.length,0);
 for(let i=0;i<10;i++)await add(await newKey());
 assert.equal((await keys())[0].devices.length,7);
 assert.equal((await keys())[0].public_key,primary);
});
