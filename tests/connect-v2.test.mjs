import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
const db=new PGlite(),[owner,student,other,fourth,room,mid]=Array.from({length:6},()=>crypto.randomUUID());
const url='https://plhzfgfrlxywxaccewyh.supabase.co/storage/v1/object/authenticated/study-files/'+owner+'/'+mid+'.pdf';
const as=async who=>{await db.exec('reset role');await db.query("select set_config('test.user',$1,false)",[who]);await db.exec('set role authenticated')};
const query=async(s,p=[])=>(await db.query(s,p)).rows[0]?.r;
const rpc=(op,args={})=>query('select public.study_connect($1,$2) r',[op,JSON.stringify(args)]);
const move=(op,urls=[])=>query('select public.study_move_files($1,$2) r',[op,urls]);
const config={items:[0,1,2,3,4].map(id=>({id,choices:id===2?[0,1]:[0]})),cut:4};
before(async()=>{
 await db.exec("create role anon;create role authenticated;create schema auth;create schema study_privacy;grant usage on schema auth,study_privacy to authenticated;create function auth.uid() returns uuid language sql as $$ select current_setting('test.user',true)::uuid $$;"+
 "create table auth.users(id uuid primary key);create table public.profiles(user_id uuid primary key,username text,full_name text,avatar_url text);"+
 "create table public.friend_requests(id uuid primary key default gen_random_uuid(),sender_id uuid,receiver_id uuid,message text,created_at timestamptz default now(),responded_at timestamptz,status text);"+
 "create table public.study_blocks(user_id uuid,blocked_id uuid,primary key(user_id,blocked_id));create table study_privacy.links(owner_id uuid,code uuid);"+
 "create table public.messages(id uuid primary key,file_name text,file_url text,file_size int,created_at timestamptz,reader uuid); alter table messages enable row level security;grant select on messages to authenticated;create policy sample on messages for select to authenticated using(reader=auth.uid());");
 for(const id of [owner,student,other,fourth]){await db.query('insert into auth.users values($1)',[id]);await db.query("insert into profiles values($1,'student','Test',null)",[id]);}
 await db.query('insert into messages values($1,$2,$3,120,now(),$4)',[mid,'Sample.pdf',url,owner]);
 await db.query('insert into study_privacy.links values($1,$2)',[owner,room]);
 await db.exec(readFileSync('supabase/migrations/20261229195218_studygram_connect_quiz.sql','utf8'));
});
after(()=>db.close());
test('guest cannot read keys, impersonate a pass, rescore a miss, or silently connect',async()=>{
 await db.exec('set role anon');await assert.rejects(rpc('mine'));await as(owner);
 for(const bad of [{...config,cut:0},{...config,cut:6},{...config,items:[...config.items,config.items[0]]},{...config,items:[...config.items,{id:7,choices:[0,1,2,3]}]}])await assert.rejects(rpc('save',bad));
 const {code}=await rpc('save',config);
 assert.equal((await rpc('view',{code})).state,'self');await as(student);
 await assert.rejects(db.query('select * from study_privacy.quizzes'));await assert.rejects(db.query('select * from study_privacy.quiz_results'));
 assert.deepEqual(await rpc('view',{code}),{username:'student',state:'ready',questions:[0,1,2,3,4]});
 assert.equal(await rpc('send',{code,passed:true}),null);
 for(const answers of [[0,0,0],[0,0,0,0,4],[0,0,0,0,'0']])await assert.rejects(rpc('score',{code,answers}));
 assert.equal((await rpc('score',{code,answers:[0,1,2,1,2]})).state,'miss');
 assert.equal((await rpc('score',{code,answers:[0,0,0,0,0]})).state,'miss');
 await as(other);assert.equal((await rpc('score',{code,answers:[0,0,1,0,3]})).state,'pass');
 await as(owner);assert.equal((await rpc('requests')).total,0);
 await as(other);for(let n=0;n<2;n++)assert.equal((await rpc('send',{code})).state,'pending');
 await as(owner);const {total,incoming:[row]}=await rpc('requests');assert.equal(total,1);assert.equal(row.quiz,true);
 await as(student);assert.equal((await rpc('decline',{request:row.id})).ok,false);assert.equal(await rpc('report',{source:'request',request:row.id,reason:'spam'}),null);
 await as(owner);assert.equal((await rpc('report',{source:'request',request:row.id,reason:'safety'})).ok,true);
 assert.equal((await rpc('block',{source:'request',request:row.id})).ok,true);
 assert.equal((await rpc('requests')).total,0);
 await as(other);assert.equal(await rpc('view',{code}),null);assert.equal(await rpc('send',{code}),null);
 await as(fourth);assert.equal((await rpc('score',{code,answers:[0,0,0,0,0]})).state,'pass');
 await as(owner);const next=await rpc('save',{...config,previous:code});assert.notEqual(code,next.code);
 await as(fourth);assert.equal(await rpc('send',{code}),null);assert.equal(await rpc('send',{code:next.code}),null);
 await rpc('block',{source:'profile',code:room});assert.equal(await rpc('view',{code:next.code}),null);
 await as(owner);await rpc('off',{previous:next.code});await as(student);assert.equal(await rpc('view',{code:next.code}),null);
});
test('move checklist returns only accessible files to the owner, rechecks membership and expires',async()=>{
 await as(student);assert.ok((await move('prepare',[url])).unavailable);
 await as(owner);assert.equal((await move('prepare',[url,url])).files.length,1);
 await as(other);assert.deepEqual(await move('list'),{});await move('clear');
 await as(owner);assert.equal((await move('list')).files[0].url,url);
 await db.exec('reset role;update messages set reader=null');await as(owner);assert.deepEqual((await move('list')).files,[]);
 await db.exec("reset role;update study_privacy.download_moves set expires=now()-interval '2 seconds'");await as(owner);assert.deepEqual(await move('list'),{});
 await db.query("reset role");await db.query('update messages set reader=$1',[owner]);
 const cleanup=readFileSync('supabase/migrations/20261229195218_studygram_connect_quiz.sql','utf8').match(/'((?:delete from study_privacy.download_moves where expires)[^\n]+)'\);/)[1].replaceAll("''","'");
 await db.exec(cleanup);
 assert.equal(await query('select count(*)::int r from study_privacy.download_moves'),0);
 await as(owner);assert.equal((await move('prepare',[url])).count,1);
 await db.exec('reset role');await db.exec(cleanup);await as(owner);assert.equal((await move('prepare',[url])).count,1);
 await move('clear');assert.deepEqual(await move('list'),{});
});

test('a passing guest and accepting owner get one direct chat, even after a retry',async()=>{
  // Run the shipped direct chat transaction against fictional relationships only.
  await db.exec(`reset role;
    create table public.conversations(id uuid primary key default gen_random_uuid(),type text,created_by uuid,created_at timestamptz default now());
    create table public.conversation_participants(conversation_id uuid,user_id uuid,role text,primary key(conversation_id,user_id));
    create table public.user_swipes(swiper_id uuid,swiped_id uuid,direction text);
    create table study_privacy.inbox_state(owner_id uuid,chat_id uuid,hidden boolean,archived boolean);
    create function public.is_conversation_member(a uuid,c uuid) returns boolean language sql as
    $$ select exists(select from public.conversation_participants where conversation_id=c and user_id=a) $$;`);
  const migration=readFileSync('supabase/migrations/20261228152115_studygram_inbox.sql','utf8');
  const start=migration.indexOf('create function study_privacy.direct_chat(');
  const end=migration.indexOf('-- Keep normal row policies',start);
  assert.ok(start>=0&&end>start);
  await db.exec(migration.slice(start,end));
  const pair=[crypto.randomUUID(),crypto.randomUUID()];
  for(const id of pair){
    await db.query('insert into auth.users values($1)',[id]);
    await db.query("insert into profiles values($1,'fictional','Practice',null)",[id]);
  }
  const [host,guest]=pair;
  const accept=(peer,id)=>query('select public.study_direct_chat($1,$2) r',[peer,id]);
  await as(host);
  const {code}=await rpc('save',config);
  await as(guest);
  assert.equal((await rpc('view',{code})).state,'ready');
  // Four matches out of five hits the cutoff exactly.
  assert.equal((await rpc('score',{code,answers:[0,0,1,0,1]})).state,'pass');
  await as(host);
  assert.equal((await rpc('requests')).total,0);
  await as(guest);
  assert.equal((await rpc('send',{code})).state,'pending');
  assert.equal((await rpc('send',{code})).state,'pending');
  await as(host);
  const {incoming,total}=await rpc('requests');
  assert.equal(total,1);
  const {id,quiz,sender_id}=incoming[0];
  assert.ok(quiz);
  assert.equal(sender_id,guest);
  await as(guest);
  await assert.rejects(accept(host,id));
  await as(student);
  await assert.rejects(accept(guest,id));
  await as(host);
  const chat=await accept(guest,id);
  assert.ok(chat);
  assert.equal(await accept(guest,id),chat);
  assert.equal((await rpc('requests')).total,0);
  await as(guest);
  assert.equal(await accept(host,null),chat);
  for(const action of ['view','send','score'])assert.equal((await rpc(action,{code})).state,'accepted');
  await db.exec('reset role');
  assert.equal(await query('select count(*)::int r from conversations'),1);
  assert.equal(await query('select count(*)::int r from conversation_participants'),2);
  assert.equal(await query("select count(*)::int r from friend_requests where status='accepted' and sender_id=$1",[guest]),1);
});
