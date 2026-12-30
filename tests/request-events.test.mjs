import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const migration=readFileSync(new URL('../supabase/migrations/20261230000701_studygram_request_events.sql',import.meta.url),'utf8');
test('request publication checks both RLS policies, is repeatable and exposes no other requests',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create schema auth;create function auth.uid() returns text language sql stable as $$select current_setting('test.subject')$$;
      create role authenticated;create table friend_requests(id int primary key, sender_id text, receiver_id text);
      insert into friend_requests values(1,'teacher','student'),(2,'other','teacher');
      grant usage on schema auth to authenticated;grant select on friend_requests to authenticated;
      alter table friend_requests enable row level security;
      create policy sent on friend_requests for select using(auth.uid()=sender_id);
      create policy received on friend_requests for select using(auth.uid()=receiver_id);
      create policy too_wide on friend_requests for select using(true);
      create publication supabase_realtime;`);
    await assert.rejects(db.exec(migration),/Check request access/);
    await db.exec('drop policy too_wide on friend_requests;');
    await db.exec(migration);await db.exec(migration);
    assert.equal((await db.query('select tablename from pg_publication_tables')).rows[0].tablename,'friend_requests');
    await db.exec('set role authenticated');
    for(const [name,ids] of [['teacher',[1,2]],['student',[1]],['visitor',[]]]){
      await db.query("select set_config('test.subject',$1,false)",[name]);
      assert.deepEqual((await db.query('select id from friend_requests order by id')).rows.map(row=>row.id),ids);
    }
  }finally{await db.close()}
});
