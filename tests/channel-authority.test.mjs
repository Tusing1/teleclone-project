import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const text=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const migration=text('supabase/migrations/20261229052000_studygram_channel_authority.sql');
const previous=text('drizzle/migrations/0000_selected_security_access_and_integrity.sql');
const member=previous.slice(previous.indexOf('CREATE OR REPLACE FUNCTION public.security_member'),previous.indexOf('$$;',previous.indexOf('CREATE OR REPLACE FUNCTION public.is_conversation_member'))+3);

test('isolated channel authority, discussion sync, private reactions and attendance',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 const [owner,admin,peer,other,channel,discussion,group,direct,msg,call,inv]=Array.from({length:11},()=>randomUUID());
 const q=async(s,...v)=>(await db.query(s,v)).rows;
 const as=async id=>db.exec(`reset role; set role authenticated; set app.uid='${id}'`);
 const deny=async sql=>assert.rejects(()=>db.exec(sql),e=>e.code==='42501');
 const defs={
  conversations:'type text,name text,description text,avatar_url text,created_by uuid,created_at timestamptz default now(),updated_at timestamptz,linked_discussion_id uuid,is_archived boolean,pinned_message_id uuid,subscriber_count integer default 0',
  conversation_participants:"conversation_id uuid,user_id uuid,role text default 'member',unique(conversation_id,user_id)",
  messages:'sender_id uuid,conversation_id uuid,is_read boolean default false,created_at timestamptz default now(),content text',
  channel_banned_users:'conversation_id uuid,user_id uuid,banned_by uuid',
  friend_requests:'sender_id uuid,receiver_id uuid,status text', study_blocks:'user_id uuid,blocked_id uuid',
  call_participants:'user_id uuid,call_id uuid,joined_at timestamptz,left_at timestamptz,is_muted boolean',
  calls:'conversation_id uuid',scheduled_calls:'conversation_id uuid,created_by uuid,title text,description text,scheduled_at timestamptz,call_type text,is_cancelled boolean default false',
  channel_invite_links:'conversation_id uuid,created_by uuid,name text,max_uses integer,uses_count integer default 0,expires_at timestamptz,is_active boolean',
  invite_link_uses:'invite_link_id uuid,user_id uuid',
  message_views:'user_id uuid,message_id uuid',message_reactions:'user_id uuid,message_id uuid,emoji text',
  study_tokens:'user_id uuid',premium_unlocks:'user_id uuid',token_transactions:'user_id uuid',user_roles:'user_id uuid'
 };
 await db.exec(`create role authenticated;create role anon; create schema auth; create schema study_privacy;
 grant usage on schema auth to authenticated;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;`);
 for(const [table,fields] of Object.entries(defs)){
   await db.exec(`create table ${table}(id uuid primary key default gen_random_uuid(),${fields});grant all on ${table} to authenticated;alter table ${table} enable row level security;`);
 }
 await db.exec(member);
 // Install the policy names and operations the migration expects, never production data.
 for(const [,name,table] of migration.matchAll(/alter policy "([^"]+)" on public\.(\w+)/gi)){
   const op=name.includes('delete')||name.includes('remove')?'delete':name.includes('update')||name.includes('roles')?'update':name.includes('create')||name.includes('add')?'insert':'select';
   await db.exec(`create policy "${name}" on ${table} for ${op} to authenticated ${op==='insert'?'with check(true)':'using(true)'};`);
 }
 for(const table of ['conversations','conversation_participants'])await db.exec(`create policy read_members on ${table} for select to authenticated using(public.is_conversation_member(auth.uid(),${table==='conversations'?'id':'conversation_id'}))`);
 for(const table of ['messages','message_reactions','channel_banned_users','call_participants','invite_link_uses','calls'])await db.exec(`create policy fixture on ${table} to authenticated using(true) with check(true)`);
 await db.exec(`insert into conversations(id,type,created_by,linked_discussion_id) values('${channel}','channel','${owner}','${discussion}'),('${discussion}','group','${owner}',null),('${group}','group','${other}',null),('${direct}','direct','${owner}',null);
 insert into conversation_participants(conversation_id,user_id,role) values('${channel}','${owner}','owner'),('${channel}','${admin}','admin'),('${channel}','${peer}','member'),('${discussion}','${owner}','owner'),('${group}','${other}','owner'),('${direct}','${owner}','owner');
 insert into messages(id,conversation_id,sender_id) values('${msg}','${channel}','${owner}');
 insert into message_reactions(message_id,user_id,emoji) values('${msg}','${owner}','like'),('${msg}','${peer}','like');
 insert into message_views(message_id,user_id) values('${msg}','${owner}'),('${msg}','${peer}');
 insert into channel_invite_links(id,conversation_id,created_by) values('${inv}','${channel}','${owner}');
 insert into calls(id,conversation_id) values('${call}','${channel}');
 insert into friend_requests(sender_id,receiver_id,status) values('${owner}','${peer}','accepted'),('${owner}','${other}','pending');`);
 await db.exec(migration);
 const streak=text('supabase/migrations/20251226064043_63b2a525-ce04-46c6-aaee-ba36dfa16c8b.sql');
 await db.exec(streak.slice(0,streak.indexOf('-- Create token_purchases table')));
 await db.exec('create table profiles(user_id uuid);grant all on login_streaks,profiles to authenticated');
 await db.exec(streak.slice(streak.indexOf('CREATE OR REPLACE FUNCTION public.initialize_user_login_streak'),streak.indexOf('-- Initialize login_streaks for existing users')));
 await db.exec('create policy "Members can view scheduled calls" on scheduled_calls for select to authenticated using(true)');
 await db.exec(text('supabase/migrations/20261229120000_studygram_streak_schedule.sql'));
 await as(peer);
 await q('insert into profiles values($1)',peer);
 assert.equal((await q('select current_streak from login_streaks'))[0].current_streak,0);
 await deny('update login_streaks set current_streak=5');
 await deny("insert into login_streaks(user_id) values(auth.uid())");
 await deny('delete from login_streaks');
 await as(owner);
 assert.equal((await q('select * from login_streaks')).length,0);
 const [scheduled]=await q("insert into scheduled_calls(conversation_id,created_by,title) values($1,$2,'class') returning id",channel,owner);
 await as(peer);
 assert.equal((await q('select * from scheduled_calls')).length,1);
 assert.equal((await q('update scheduled_calls set is_cancelled=true returning id')).length,0);
 await as(admin);
 const cancelled=await q('update scheduled_calls set is_cancelled=true where conversation_id=$1 and id=$2 returning id',channel,scheduled.id);
 assert.deepEqual(cancelled,[scheduled]);
 for(const who of [admin,owner,peer]){
   await as(who);
   assert.equal((await q('select * from scheduled_calls')).length,0);
   assert.equal((await q('update scheduled_calls set is_cancelled=false returning id')).length,0);
 }
 await db.exec('reset role');
 assert.deepEqual(await q('select title,is_cancelled from scheduled_calls'),[{title:'class',is_cancelled:true}]);
 await q('update login_streaks set current_streak=3');
 await as(peer);
 assert.equal((await q('select current_streak from login_streaks'))[0].current_streak,3);
 await db.exec('reset role');
 await db.exec(text('supabase/migrations/20251222133057_a0dda201-e185-45e8-afd9-83f1e668b4ba.sql'));
 await db.exec('grant all on discussion_restricted_members to authenticated');
 await db.exec(text('supabase/migrations/20261229053500_studygram_moderation_integrity.sql'));
 await as(owner);
 assert.equal((await q('insert into messages(sender_id,conversation_id,is_read) values($1,$2,true) returning is_read',owner,channel))[0].is_read,false);
 assert.equal((await q("update messages set is_read=true,content='edited' where id=$1 returning is_read,content",msg))[0].is_read,false);
 assert.equal((await q('select content from messages where id=$1',msg))[0].content,'edited');
 await as(admin);
 const restrict=(by,id=channel)=>`insert into discussion_restricted_members(conversation_id,user_id,restricted_by) values('${id}','${peer}','${by}')`;
 await deny(restrict(owner));
 await db.exec(restrict(admin));
 await deny(`update discussion_restricted_members set restricted_by='${owner}'`);
 await deny(`update discussion_restricted_members set user_id='${other}'`);
 assert.equal((await q("update discussion_restricted_members set reason='test' returning restricted_by"))[0].restricted_by,admin);
 await as(peer);
 assert.equal((await q('select * from discussion_restricted_members')).length,1);
 assert.equal((await q('delete from discussion_restricted_members returning id')).length,0);
 await as(admin);
 await deny(`update conversations set linked_discussion_id='${group}' where id='${channel}'`);
 await deny(`update conversations set name='rename' where id='${channel}'`);
 await deny(`update conversations set created_by='${admin}' where id='${channel}'`);
 await deny(`insert into channel_invite_links(conversation_id,created_by) values('${channel}','${owner}')`);
 assert.equal((await q("update conversation_participants set role='admin' where user_id=$1 returning role",peer)).length,0);
 assert.equal((await q("update conversations set pinned_message_id=$1 where id=$2 returning id",msg,channel)).length,1);
 assert.equal((await q("delete from conversations where id=$1 returning id",channel)).length,0);
 await as(owner);
 assert.equal((await q("update conversations set name='changed' where id=$1 returning id",channel)).length,1);
 assert.equal((await q("update conversation_participants set role='admin' where conversation_id=$1 and user_id=$2 returning role",channel,peer)).length,1);
 await q("update conversation_participants set role='member' where conversation_id=$1 and user_id=$2",channel,peer);
 await deny(`insert into conversation_participants(conversation_id,user_id) values('${direct}','${peer}')`);
 await deny(`insert into conversation_participants(conversation_id,user_id) values('${channel}','${other}')`);
 assert.deepEqual((await q('select user_id from study_group_contacts()')).map(u=>u.user_id),[peer]);
 await deny(`select study_create_room('group','Bad',null,array['${other}'::uuid],false)`);
 const created=(await q("select study_create_room('channel','New',null,array[$1::uuid,$1::uuid],true) room",peer))[0].room;
 assert.ok(created.id&&created.discussionId);
 const empty=(await q("select study_create_room('channel','Clean',null,'{}',false) room"))[0].room;
 await deny(`update conversations set linked_discussion_id='${group}' where id='${empty.id}'`);
 await deny(`update conversations set linked_discussion_id='${discussion}' where id='${empty.id}'`);
 const fresh=(await q("select study_create_room('group','Discussion',null,'{}',false) room"))[0].room;
 await q('update conversations set linked_discussion_id=$1 where id=$2',fresh.id,empty.id);
 await as(peer);
 await deny(`select study_sync_discussion('${channel}',null,'sync_all')`);
 assert.equal((await q("select study_sync_discussion($1,$2,'add') ok",channel,peer))[0].ok,true);
 assert.equal((await q('select * from message_views')).length,1);
 assert.equal((await q('select * from message_reactions')).length,1);
 const [reaction]=await q('select * from study_reaction_totals(array[$1::uuid])',msg);
 assert.equal(Number(reaction.total),2);assert.equal(reaction.mine,true);
 assert.equal((await q('select * from channel_invite_links')).length,0);
 assert.equal((await q("insert into messages(sender_id,conversation_id,created_at) values($1,$2,'2000-01-01') returning created_at>now()-interval '10 seconds' ok",peer,channel))[0].ok,true);
 const [attendance]=await q("insert into call_participants(call_id,user_id,joined_at) values($1,$2,'2000-01-01') returning joined_at>now()-interval '10 seconds' ok",call,peer);
 assert.equal(attendance.ok,true);
 assert.equal((await q("update call_participants set left_at='2100-01-01' returning left_at<=clock_timestamp() ok"))[0].ok,true);
 await as(owner);
 await q('insert into channel_banned_users(conversation_id,user_id,banned_by) values($1,$2,$3)',channel,admin,owner);
 await as(admin);
 await deny(`select study_sync_discussion('${channel}',null,'sync_all')`);
 assert.equal((await q("update discussion_restricted_members set reason='forbidden' returning id")).length,0);
 assert.equal((await q("delete from discussion_restricted_members returning id")).length,0);
 assert.equal((await q("select * from discussion_restricted_members")).length,0);
 await deny(restrict(admin,discussion));
 await deny(`insert into scheduled_calls(conversation_id,created_by) values('${channel}','${admin}')`);
 assert.equal((await q("delete from messages where id=$1 returning id",msg)).length,0);
 assert.equal((await q("select * from conversations where id=$1",channel)).length,0);
 assert.equal((await q('select * from channel_invite_links')).length,0);
 await as(other);
 assert.equal((await q('select * from study_reaction_totals(array[$1::uuid])',msg)).length,0);
 await as(owner);
 await q('delete from conversation_participants where user_id=$1 and conversation_id=$2',peer,channel);
 await as(peer);
 assert.equal((await q('select * from conversations where id=$1',discussion)).length,0);
 await deny(`select study_sync_discussion('${channel}','${peer}','add')`);
});
