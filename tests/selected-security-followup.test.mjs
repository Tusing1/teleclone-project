import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const sql = readFileSync(new URL('../supabase/selected-security-followup.sql', import.meta.url), 'utf8');
const actor = '00000000-0000-4000-8000-000000000001';
const peer = '00000000-0000-4000-8000-000000000002';
const direct = '10000000-0000-4000-8000-000000000001';
const group = '10000000-0000-4000-8000-000000000002';
const directCall = '40000000-0000-4000-8000-000000000001';
const groupCall = '40000000-0000-4000-8000-000000000002';
const objectPath = `${actor}/30000000-0000-4000-8000-000000000001.pdf`;
const fileUrl = 'https://plhzfgfrlxywxaccewyh.supabase.co/storage/v1/object/authenticated/study-files/' + objectPath;

async function owner() { await db.exec('RESET ROLE'); }
async function asUser(id = actor) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('app.uid', $1, false)", [id]);
  await db.exec('SET ROLE authenticated');
}
async function value(query) { return (await db.query(query)).rows[0]; }

before(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA study_privacy;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.uid', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA public, auth, storage, study_privacy TO authenticated, anon, service_role;
    CREATE TABLE public.ai_usage(id uuid primary key default gen_random_uuid(), user_id uuid, question_count int default 0, last_reset date default current_date);
    GRANT SELECT, INSERT, UPDATE ON public.ai_usage TO authenticated;
    ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "Users can view their own AI usage" ON public.ai_usage FOR SELECT TO authenticated USING (auth.uid()=user_id);
    CREATE POLICY "Users can insert their own AI usage" ON public.ai_usage FOR INSERT TO authenticated WITH CHECK (auth.uid()=user_id);
    CREATE POLICY "Users can update their own AI usage" ON public.ai_usage FOR UPDATE TO authenticated USING (auth.uid()=user_id);
    CREATE TABLE public.conversations(id uuid primary key, type text);
    CREATE TABLE public.conversation_participants(conversation_id uuid, user_id uuid, role text default 'member');
    CREATE TABLE public.messages(id uuid primary key default gen_random_uuid(), conversation_id uuid, file_url text);
    CREATE TABLE public.calls(id uuid primary key, conversation_id uuid, started_by uuid, started_at timestamptz default now(), ended_at timestamptz,
      is_active boolean default true, is_recording boolean default false, recording_title text, recording_url text, recorded_by uuid);
    GRANT SELECT, UPDATE ON public.calls TO authenticated;
    ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;
    CREATE FUNCTION public.is_conversation_member(_user_id uuid, _conversation_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS (SELECT 1 FROM public.conversation_participants WHERE user_id=_user_id AND conversation_id=_conversation_id)
    $$;
    CREATE POLICY calls_select ON public.calls FOR SELECT TO authenticated USING (public.is_conversation_member(auth.uid(), conversation_id));
    CREATE POLICY calls_update ON public.calls FOR UPDATE TO authenticated USING (public.is_conversation_member(auth.uid(), conversation_id));
    CREATE TABLE storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text);
    GRANT SELECT ON storage.objects TO authenticated;
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE FUNCTION study_privacy.read_attachment(p_name text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
      SELECT auth.uid() IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.messages m
        WHERE m.file_url='https://plhzfgfrlxywxaccewyh.supabase.co/storage/v1/object/authenticated/study-files/'||p_name
          AND public.is_conversation_member(auth.uid(), m.conversation_id)
      )
    $$;
    CREATE POLICY "Read attachments shared with this account" ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id='study-files' AND (owner_id=auth.uid()::text OR study_privacy.read_attachment(name)));
    INSERT INTO public.conversations(id,type) VALUES ('${direct}','direct'),('${group}','group');
    INSERT INTO public.conversation_participants(conversation_id,user_id,role) VALUES
      ('${direct}','${actor}','member'),('${direct}','${peer}','member'),
      ('${group}','${actor}','owner'),('${group}','${peer}','admin');
    INSERT INTO public.calls(id,conversation_id,started_by) VALUES ('${directCall}','${direct}','${actor}'),('${groupCall}','${group}','${actor}');
    INSERT INTO public.ai_usage(user_id,question_count) VALUES ('${actor}',2);
    INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES ('study-files','${objectPath}','${actor}');
    INSERT INTO public.messages(conversation_id,file_url) VALUES ('${direct}','${fileUrl}');
  `);
  await db.exec(sql);
  await db.exec('CREATE TRIGGER guard_call_control BEFORE INSERT OR UPDATE ON public.calls FOR EACH ROW EXECUTE FUNCTION public.guard_call_control()');
});
after(async () => { await db.close(); });

test('Lovable migration alone leaves AI usage readable but callers cannot reset or rewrite it', async () => {
  await asUser(actor);
  assert.equal((await value('SELECT question_count FROM public.ai_usage')).question_count, 2);
  await assert.rejects(db.exec(`INSERT INTO public.ai_usage(user_id,question_count) VALUES ('${actor}',0)`));
  await assert.rejects(db.exec(`UPDATE public.ai_usage SET question_count=0,last_reset=current_date WHERE user_id='${actor}'`));
  await owner();
  assert.equal((await value('SELECT question_count FROM public.ai_usage')).question_count, 2);
});

test('file owners lose attachment reads when their chat membership is removed', async () => {
  await asUser(actor);
  assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length, 1);
  await asUser(peer);
  assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length, 1);
  await owner();
  await db.exec(`DELETE FROM public.conversation_participants WHERE conversation_id='${direct}' AND user_id='${actor}'`);
  await asUser(actor);
  assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length, 0);
  await asUser(peer);
  assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length, 1);
  await owner();
  await db.exec(`INSERT INTO public.conversation_participants(conversation_id,user_id,role) VALUES ('${direct}','${actor}','member')`);
});

test('Lovable migration alone guards direct-call recording before the additional host rule', async () => {
  await asUser(peer);
  let denied = false;
  try { await db.query(`UPDATE public.calls SET is_recording=true,recorded_by='${peer}' WHERE id='${directCall}' RETURNING id`); }
  catch (error) { denied = /Only the call host can manage recording/.test(error.message); }
  assert.equal(denied, true);

  await asUser(actor);
  const started = await db.query(`UPDATE public.calls SET is_recording=true,recorded_by='${actor}',recording_title='Class' WHERE id='${directCall}' RETURNING id`);
  assert.equal(started.affectedRows, 1);

  await asUser(peer);
  denied = false;
  try { await db.query(`UPDATE public.calls SET is_recording=false WHERE id='${directCall}' RETURNING id`); }
  catch (error) { denied = /Only the call host can manage recording/.test(error.message); }
  assert.equal(denied, true);

  await asUser(actor);
  await db.query(`UPDATE public.calls SET is_recording=false WHERE id='${directCall}' RETURNING id`);
  await asUser(peer);
  await db.query(`UPDATE public.calls SET is_recording=true,recorded_by='${peer}' WHERE id='${groupCall}' RETURNING id`);
  await db.query(`UPDATE public.calls SET is_active=false WHERE id='${directCall}' RETURNING id`);
  await owner();
  assert.equal((await value(`SELECT is_active FROM public.calls WHERE id='${directCall}'`)).is_active, false);
});

test('combined live rules allow direct hangup during recording and limit group recording to the host',async()=>{
  await owner();
  await db.exec('create table public.profiles(user_id uuid);create table public.login_streaks(user_id uuid);create function public.initialize_user_login_streak() returns trigger language plpgsql as $$begin return new; end$$;');
  await db.exec(readFileSync(new URL('../supabase/migrations/20261229130000_studygram_retire_streaks_and_host_controls.sql',import.meta.url),'utf8'));
  const live='49990000-0000-4000-8000-000000000001';
  await db.exec("select set_config('app.uid','',false);");
  await db.query('insert into public.calls(id,conversation_id,started_by) values ($1,$2,$3)',[live,direct,actor]);
  await asUser(actor);
  await db.query("update public.calls set is_recording=true,recorded_by=$1 where id=$2",[actor,live]);
  await asUser(peer);
  await assert.rejects(db.query("update public.calls set recording_title='renamed' where id=$1",[groupCall]),{code:'42501'});
  await assert.rejects(db.query("update public.calls set is_recording=false where id=$1",[live]),{code:'42501'});
  // The prior app explicitly cleared is_recording while hanging up.
  await assert.rejects(db.query('update public.calls set is_active=false,is_recording=false where id=$1',[live]),{code:'42501'});
  await owner();
  const compatibility=readFileSync(new URL('../supabase/migrations/20261229140000_studygram_direct_hangup.sql',import.meta.url),'utf8');
  await db.exec(compatibility);
  await db.exec(compatibility);
  const legacy='49990000-0000-4000-8000-000000000002';
  await db.exec("select set_config('app.uid','',false);");
  await db.query('insert into public.calls(id,conversation_id,started_by,is_recording,recorded_by) values ($1,$2,$3,true,$3)',[legacy,direct,actor]);
  await asUser(peer);
  await assert.rejects(db.query('update public.calls set is_recording=false where id=$1',[legacy]),{code:'42501'});
  await assert.rejects(db.query("update public.calls set is_active=false,is_recording=false,recording_title='forged' where id=$1",[legacy]),{code:'42501'});
  const old=await db.query('update public.calls set is_active=false,is_recording=false,ended_at=now() where id=$1 returning is_active,is_recording,recorded_by',[legacy]);
  assert.deepEqual(old.rows,[{is_active:false,is_recording:false,recorded_by:actor}]);
  const ended=await db.query('update public.calls set is_active=false,ended_at=now() where id=$1 returning is_active,is_recording,ended_at',[live]);
  assert.equal(ended.rows[0].is_active,false);
  assert.equal(ended.rows[0].is_recording,false);
  assert.ok(ended.rows[0].ended_at);
  await assert.rejects(db.query('select * from public.ai_usage'),{code:'42501'});
});
