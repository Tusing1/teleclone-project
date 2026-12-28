import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync, readdirSync} from 'node:fs';

const sql = prefix => readFileSync('supabase/migrations/'+readdirSync('supabase/migrations').find(name=>name.startsWith(prefix)),'utf8');

test('old versions see only approved labels, never private records or later edits', async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec(`create role anon; create role authenticated; create schema study_privacy;
 create schema auth; grant usage on schema auth, study_privacy to authenticated;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
 create table profiles(id uuid, interests text[]);
 insert into profiles values(gen_random_uuid(),array['Discussions','Art','Tech']);
 create table interest_categories(id uuid primary key default gen_random_uuid(),name text unique,emoji text,created_at timestamptz default now());
 alter table interest_categories enable row level security;
 create policy "Anyone can view interest categories" on interest_categories for select using(true);
 grant all on interest_categories to authenticated,anon;`);
 await db.exec(sql('20251228102759'));
 const list=async()=> (await db.query('select * from interest_categories order by name')).rows;
 const before=await list();
 assert.equal(before.length,20);
 for(const {emoji,name} of before) assert.ok(readFileSync('src/lib/interests.ts','utf8').includes("name: '"+name+"', emoji: '"+emoji+"'"));
 await db.exec("insert into interest_categories(name,emoji) values ('private','x')");
 await db.exec(sql('20261228161011'));
 await db.exec("update study_privacy.interest_categories set emoji='other';set role anon");
 await assert.rejects(list(),/permission denied/);
 await db.exec("reset role;set role authenticated");
 assert.equal((await list()).length,0);
 await db.exec("set app.uid='0ec4ac2d-0423-4e27-a506-2bae947a1197'");
 assert.deepEqual(await list(),before);
 await assert.rejects(db.query('select * from study_privacy.interest_categories'),/permission denied/);
 await assert.rejects(db.query("delete from interest_categories"),/permission denied|cannot delete/);
 await db.exec("reset role");
 assert.deepEqual((await db.query("select interests from profiles")).rows[0].interests,['Discussions','Art','Tech']);
});
