import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const migration=name=>readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');

test('only the owner changes protection, members keep files and admins can forward',async()=>{
 const db=new PGlite();
 const [host,admin,student,room,chat,discussion]=Array.from({length:6},()=>randomUUID());
 try{
 await db.exec(`create schema study_privacy;create schema auth; create role anon;create role authenticated;
  create function auth.uid() returns uuid language sql stable as $$select current_setting('app.uid')::uuid$$;
  create table conversations(id uuid primary key,type text,linked_discussion_id uuid);
  create table messages(id uuid default gen_random_uuid(),conversation_id uuid,sender_id uuid,file_url text);
  create table conversation_participants(user_id uuid,conversation_id uuid,role text);
  create function public.security_member(actor uuid,room uuid) returns boolean language sql stable as $$
    select exists(select 1 from public.conversation_participants where conversation_id=room and user_id=actor) $$;
  grant usage on schema auth,study_privacy to authenticated;
  grant select on all tables in schema public to authenticated;
  grant insert on messages to authenticated;
  insert into conversations values ('${room}','channel','${discussion}'),('${chat}','direct',null),('${discussion}','group',null);
  insert into conversation_participants select x::uuid,y::uuid,z from (values ('${host}','owner'),('${admin}','admin'),('${student}','member')) people(x,z)
    cross join (values('${room}'),('${chat}'),('${discussion}')) rooms(y);
  insert into messages(conversation_id,sender_id,file_url) values('${room}','${host}','private.pdf'),('${discussion}','${student}','sample.png');`);
 const authority=migration('20261229052000_studygram_channel_authority.sql');
 await db.exec(authority.slice(authority.indexOf('create or replace function public.conversation_actor_role'),authority.indexOf('create function study_privacy.accepted_contact')));
 await db.exec(migration('20261231123000_protected_rooms.sql'));
 const actor=id=>db.exec(`set role authenticated;set app.uid='${id}';`);
 const toggle=(id,value)=>db.query(`update conversations set protect_content=$1 where id=$2`,[value,id]);
 const share=(id,file)=>db.query('insert into messages(conversation_id,sender_id,file_url) values($1,$2,$3)',[chat,id,file]);
 await actor(admin);await assert.rejects(toggle(room,true),/owner/);
 await actor(host);await assert.rejects(toggle(chat,true),/owner/);
 await toggle(room,true);
 await actor(student);
 await assert.rejects(toggle(room,false),/owner/);
 await assert.rejects(share(student,'private.pdf'),/cannot be shared/);
 await assert.rejects(share(student,'sample.png'),/cannot be shared/);
 assert.equal((await db.query('select * from messages')).rows.length,2);
 await actor(admin);await share(admin,'private.pdf');
 await actor(host);await toggle(room,false);
 await actor(student);await share(student,'sample.png');
 }finally{await db.close()}
});
