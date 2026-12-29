import {PGlite} from '@electric-sql/pglite';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('signup, archived totals, AI counter and recording permissions on synthetic data', async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 const host='00000000-0000-4000-8000-000000000001',peer=host.slice(0,-1)+'2';
 const q=async stmt=>(await db.query(stmt)).rows;
 const deny=stmt=>assert.rejects(q(stmt),{code:'42501'});
 await db.exec(`
 create schema auth;create schema study_privacy;create role authenticated;create role anon;create role service_role bypassrls;
 create function auth.uid() returns uuid language sql stable as $$select current_setting('test.actor')::uuid$$;
 grant usage on schema auth to authenticated;
 create table profiles(user_id uuid);create table login_streaks(user_id uuid);create table ai_usage(n integer);
 create function initialize_user_login_streak() returns trigger language plpgsql security definer as $$
 begin insert into login_streaks values(new.user_id);return new; end$$;
 create trigger on_profile_created_init_streak after insert on profiles for each row execute function initialize_user_login_streak();
 insert into profiles values('${host}');
 create table calls(started_by uuid,is_active boolean default true,is_recording boolean default false, recorded_by uuid, recording_title text, recording_url text);
 grant all on all tables in schema public to anon,authenticated,service_role;
 alter table ai_usage enable row level security;alter table login_streaks enable row level security;
 create policy original on login_streaks for all using(true);
 create policy original on ai_usage for all using(true);
 `);
 await db.exec(readFileSync('supabase/migrations/20261229130000_studygram_retire_streaks_and_host_controls.sql','utf8'));
 await db.exec(`set role authenticated;set test.actor='${host}';insert into profiles values('${peer}');`);
 await deny('select * from login_streaks');await deny('insert into login_streaks values(auth.uid())');
 await deny('insert into ai_usage values(2)');await deny('update ai_usage set n=1');await deny('select * from ai_usage');
 await db.exec('set role service_role;insert into ai_usage values(3);');
 await deny('select * from login_streaks');
 await db.exec('reset role');
 assert.deepEqual(await q('select * from login_streaks'),[{user_id:host}]);
 assert.deepEqual(await q('select * from ai_usage'),[{n:3}]);
 await db.exec('set role authenticated;insert into calls(started_by) values(auth.uid());');
 await deny(`update calls set is_recording=true, recorded_by='${peer}'`);
 await db.exec(`set test.actor='${peer}'`);
 await deny('update calls set is_recording=true,recorded_by=auth.uid()');
 await deny("update calls set recording_title='untitled'");
 await db.exec(`set test.actor='${host}';update calls set is_recording=true,recorded_by=auth.uid();set test.actor='${peer}'`);
 await deny('update calls set is_recording=false');
 await deny("update calls set is_active=false,recording_url='changed'");
 assert.deepEqual(await q('update calls set is_active=false,is_recording=false returning is_active,is_recording'),[{is_active:false,is_recording:false}]);
 await db.exec(`set test.actor='${host}';update calls set recording_url='saved'`);
 await deny('update calls set is_recording=true');
});
