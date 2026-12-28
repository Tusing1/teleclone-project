import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const db=new PGlite();
const sql=readFileSync(new URL('../supabase/selected-security-fixes.sql',import.meta.url),'utf8');
const actor='00000000-0000-4000-8000-000000000001', peer='00000000-0000-4000-8000-000000000002', stranger='00000000-0000-4000-8000-000000000003';
const conv='10000000-0000-4000-8000-000000000001', discussion='10000000-0000-4000-8000-000000000002', direct='10000000-0000-4000-8000-000000000003';
const invite='20000000-0000-4000-8000-000000000001', message='30000000-0000-4000-8000-000000000001', call='40000000-0000-4000-8000-000000000001';
const definitions={
 user_roles:'user_id uuid,role public.app_role', profiles:'user_id uuid',token_purchases:'user_id uuid',
 conversations:"name text,type text,description text,avatar_url text,subscriber_count int default 0,linked_discussion_id uuid",
 conversation_participants:"conversation_id uuid,user_id uuid,role text default 'member'",
 channel_banned_users:'conversation_id uuid,user_id uuid,banned_by uuid,banned_at timestamptz default now()',
 channel_invite_links:'conversation_id uuid,code text,created_by uuid,is_active boolean default true,expires_at timestamptz,max_uses int,uses_count int default 0',
 invite_link_uses:'invite_link_id uuid,user_id uuid,joined_at timestamptz default now()',
 friend_requests:"sender_id uuid,receiver_id uuid,status text default 'pending',message text,created_at timestamptz default now(),responded_at timestamptz",
 user_matches:'user1_id uuid,user2_id uuid,conversation_id uuid,matched_at timestamptz default now()',
 user_swipes:'swiper_id uuid,swiped_id uuid,direction text',
 calls:'conversation_id uuid,started_by uuid,started_at timestamptz default now(),ended_at timestamptz,is_active boolean default true',
 call_signals:'call_id uuid,from_user uuid,to_user uuid',call_participants:'call_id uuid,user_id uuid,joined_at timestamptz default now(),left_at timestamptz',
 scheduled_calls:'conversation_id uuid,is_cancelled boolean default false',
 messages:'conversation_id uuid,sender_id uuid,view_count int default 0,content text',
 message_views:'message_id uuid,user_id uuid,unique(message_id,user_id)',
 user_referrals:'referrer_id uuid,referred_id uuid',study_tokens:'user_id uuid,balance int default 0,total_earned int default 0,updated_at timestamptz default now()',token_transactions:'user_id uuid,amount int,activity_type text,transaction_type text,description text',premium_unlocks:'user_id uuid,can_see_likes boolean',
};
async function owner(){await db.exec('RESET ROLE');}
async function asUser(id=actor){await db.exec('RESET ROLE');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('SET ROLE authenticated');}
async function value(query){return (await db.query(query)).rows[0];}
before(async()=>{
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE SCHEMA storage;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 CREATE TYPE public.app_role AS ENUM ('admin','moderator','user');
 GRANT USAGE ON SCHEMA public,auth,storage TO authenticated,anon,service_role;
 CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array($1,'/') $$;`);
 for(const [name,cols] of Object.entries(definitions)) await db.exec(`CREATE TABLE public.${name}(id uuid primary key default gen_random_uuid(),${cols}); GRANT ALL ON public.${name} TO authenticated,anon,service_role; ALTER TABLE public.${name} ENABLE ROW LEVEL SECURITY;`);
 await db.exec(`CREATE TABLE storage.objects(id uuid primary key default gen_random_uuid(),name text,bucket_id text,owner_id text);GRANT ALL ON storage.objects TO authenticated,anon;ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
 CREATE FUNCTION public.conversation_actor_role(uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT role FROM public.conversation_participants WHERE conversation_id=$1 AND user_id=auth.uid() LIMIT 1 $$;`);
 const policies=new Map();
 for(const m of sql.matchAll(/(?:ALTER|DROP) POLICY (?:(?:"([^"]+)")|(\w+)) ON (public|storage)\.(\w+)/g)) policies.set(`${m[3]}.${m[4]}|${m[1]||m[2]}`,m);
 for(const [key,m] of policies){
  const name=m[1]||m[2], table=`${m[3]}.${m[4]}`;
  let cmd='SELECT';
  if(/insert|create|send|upload|record/i.test(name)) cmd='INSERT';
  if(/update|premium status/.test(name)) cmd='UPDATE';
  if(name==='Users can update their own premium status') cmd='INSERT';
  if(name==='Admins can manage roles') cmd='ALL';
  const condition=/^Admins/.test(name) ? 'false' : 'true';
  await db.exec(`CREATE POLICY "${name}" ON ${table} FOR ${cmd} ${cmd==='INSERT'?`WITH CHECK (${condition})`:`USING (${condition})`}`);
 }
 await db.exec(`CREATE POLICY "Admins can ban users" ON public.channel_banned_users FOR INSERT TO authenticated WITH CHECK(public.conversation_actor_role(conversation_id) IN ('owner','admin'));
 CREATE POLICY "Authenticated users can create matches" ON public.user_matches FOR INSERT TO authenticated WITH CHECK(auth.uid() IN (user1_id,user2_id));`);
 await db.exec(`INSERT INTO public.conversations(id,type,linked_discussion_id) VALUES('${conv}','channel','${discussion}'),('${discussion}','group',null),('${direct}','direct',null);
 INSERT INTO public.conversation_participants(conversation_id,user_id,role) VALUES('${conv}','${actor}','owner'),('${conv}','${peer}','member'),('${discussion}','${peer}','member'),('${direct}','${actor}','member'),('${direct}','${peer}','member');
 INSERT INTO public.channel_invite_links(id,conversation_id,created_by,code) VALUES('${invite}','${conv}','${actor}','valid');
 INSERT INTO public.messages(id,conversation_id,sender_id) VALUES('${message}','${conv}','${peer}');
 INSERT INTO public.calls(id,conversation_id,started_by) VALUES('${call}','${direct}','${actor}');
 INSERT INTO public.call_signals(call_id,from_user,to_user) VALUES('${call}','${actor}','${peer}');
 INSERT INTO public.call_participants(call_id,user_id,left_at) VALUES('${call}','${actor}',now()),('${call}','${peer}',now());
 INSERT INTO public.user_roles(user_id,role) VALUES('${peer}','admin');
 INSERT INTO public.study_tokens(user_id,balance) VALUES('${actor}',5);`);
 await db.exec(sql);
 await db.exec(`CREATE POLICY "System can create referrals" ON public.user_referrals FOR INSERT WITH CHECK(auth.uid()=referred_id);`);
 await db.exec(readFileSync(new URL('../supabase/selected-security-referral-self.sql',import.meta.url),'utf8'));
 await db.exec('CREATE TRIGGER award_referral_tokens AFTER INSERT ON public.user_referrals FOR EACH ROW EXECUTE FUNCTION public.award_referral_tokens()');
 await db.exec(`CREATE POLICY fixture_messages_read ON public.messages FOR SELECT TO authenticated USING(public.is_conversation_member(auth.uid(),conversation_id));
 CREATE POLICY fixture_messages_write ON public.messages FOR UPDATE TO authenticated USING(sender_id=auth.uid());
 CREATE POLICY fixture_calls_read ON public.calls FOR SELECT TO authenticated USING(public.is_conversation_member(auth.uid(),conversation_id));
 CREATE POLICY fixture_calls_update ON public.calls FOR UPDATE TO authenticated USING(public.is_conversation_member(auth.uid(),conversation_id));
 CREATE POLICY fixture_calls_insert ON public.calls FOR INSERT TO authenticated WITH CHECK(public.is_conversation_member(auth.uid(),conversation_id));
 CREATE TRIGGER guard_call_control BEFORE INSERT OR UPDATE ON public.calls FOR EACH ROW EXECUTE FUNCTION public.guard_call_control();
 CREATE POLICY fixture_tokens_read ON public.study_tokens FOR SELECT TO authenticated USING(user_id=auth.uid());
 CREATE POLICY fixture_matches_read ON public.user_matches FOR SELECT TO authenticated USING(user1_id=auth.uid() OR user2_id=auth.uid());
 CREATE POLICY fixture_requests_read ON public.friend_requests FOR SELECT TO authenticated USING(sender_id=auth.uid() OR receiver_id=auth.uid());`);
});
after(async()=>{await db.close()});
test('anonymous users cannot invoke private lookup or view functions',async()=>{
 await owner();const row=await value("SELECT has_function_privilege('anon','public.has_role(uuid,public.app_role)','execute') AS role,has_function_privilege('anon','public.get_invite_details(text)','execute') AS invite,has_function_privilege('anon','public.record_message_view(uuid,uuid)','execute') AS views");assert.deepEqual(row,{role:false,invite:false,views:false});
});
test('role and relationship helpers refuse arbitrary other-user identifiers',async()=>{
 await asUser();assert.equal((await value(`select public.has_role('${peer}','admin') as allowed`)).allowed,false);
 assert.equal((await value(`select public.has_user_relationship('${peer}','${stranger}') as allowed`)).allowed,false);
 await asUser(stranger);assert.equal((await value(`select public.is_conversation_member('${actor}','${conv}') as allowed`)).allowed,false);
});
test('invalid invitations reveal no metadata',async()=>{
 for(const update of ["expires_at=now()-interval '1 day'","is_active=false","max_uses=0"]){await owner();await db.exec(`UPDATE public.channel_invite_links SET ${update} WHERE id='${invite}'`);await asUser(stranger);assert.equal((await value("SELECT public.get_invite_details('valid') as details")).details,null);await owner();await db.exec(`UPDATE public.channel_invite_links SET expires_at=null,is_active=true,max_uses=null WHERE id='${invite}'`);}
 await owner();await db.exec(`UPDATE public.conversation_participants SET role='member' WHERE conversation_id='${conv}' AND user_id='${actor}'`);await asUser(stranger);assert.equal((await value("SELECT public.get_invite_details('valid') as details")).details,null);await owner();await db.exec(`UPDATE public.conversation_participants SET role='owner' WHERE conversation_id='${conv}' AND user_id='${actor}'`);
});
test('invite joins are recorded only by the join function and counts stay accurate',async()=>{
 await asUser(stranger);await assert.rejects(db.exec(`INSERT INTO public.invite_link_uses(invite_link_id,user_id) VALUES('${invite}','${stranger}')`));
 assert.equal((await value("SELECT public.join_channel_with_invite_code('valid') as result")).result.success,true);
 await owner();assert.equal((await value(`SELECT subscriber_count FROM public.conversations WHERE id='${conv}'`)).subscriber_count,3);
 await db.exec(`DELETE FROM public.conversation_participants WHERE user_id='${stranger}' AND conversation_id='${conv}'`);
 assert.equal((await value(`SELECT subscriber_count FROM public.conversations WHERE id='${conv}'`)).subscriber_count,2);
 await asUser(peer);assert.equal((await db.query('SELECT * FROM public.invite_link_uses')).rows.length,0);await asUser(actor);assert.equal((await db.query('SELECT * FROM public.invite_link_uses')).rows.length,1);
});
test('bans override leftover discussion membership and active invitations',async()=>{
 await owner();await db.exec(`INSERT INTO public.channel_banned_users(conversation_id,user_id,banned_by) VALUES('${conv}','${peer}','${actor}')`);
 await asUser(peer);assert.equal((await value(`SELECT public.is_conversation_member('${peer}','${discussion}') AS allowed`)).allowed,false);await assert.rejects(db.exec("SELECT public.join_channel_with_invite_code('valid')"));
 await owner();await db.exec(`DELETE FROM public.channel_banned_users WHERE user_id='${peer}'`);
});
test('ban issuer and time are bound to the acting administrator',async()=>{
 await asUser(actor);await db.exec(`INSERT INTO public.channel_banned_users(conversation_id,user_id,banned_by,banned_at) VALUES('${conv}','${stranger}','${peer}','2000-01-01')`);
 await owner();const row=await value(`SELECT banned_by,extract(year from banned_at)::int AS year FROM public.channel_banned_users WHERE user_id='${stranger}'`);assert.equal(row.banned_by,actor);assert.notEqual(row.year,2000);await db.exec(`DELETE FROM public.channel_banned_users WHERE user_id='${stranger}'`);
});
test('friendship requires a pending request and identities cannot be rewritten',async()=>{
 await asUser(actor);await assert.rejects(db.exec(`INSERT INTO public.friend_requests(sender_id,receiver_id,status) VALUES('${actor}','${peer}','accepted')`));
 await db.exec(`INSERT INTO public.friend_requests(sender_id,receiver_id) VALUES('${actor}','${peer}')`);
 await asUser(peer);await assert.rejects(db.exec(`UPDATE public.friend_requests SET sender_id='${stranger}',status='accepted' WHERE receiver_id='${peer}'`));
 await db.exec(`UPDATE public.friend_requests SET status='accepted' WHERE receiver_id='${peer}'`);
});
test('match insertion requires mutual right swipes',async()=>{
 await asUser(actor);await assert.rejects(db.exec(`INSERT INTO public.user_matches(user1_id,user2_id) VALUES('${actor}','${stranger}')`));
 await owner();await db.exec(`INSERT INTO public.user_swipes(swiper_id,swiped_id,direction) VALUES('${actor}','${stranger}','right'),('${stranger}','${actor}','right')`);await asUser(actor);await db.exec(`INSERT INTO public.user_matches(user1_id,user2_id) VALUES('${actor}','${stranger}')`);
});
test('call starts use server time and ended call times cannot be rewritten',async()=>{
 await asUser(actor);await db.exec(`INSERT INTO public.calls(conversation_id,started_by,started_at) VALUES('${direct}','${actor}','2000-01-01')`);
 await owner();assert.equal((await value("SELECT count(*)::int AS n FROM public.calls WHERE started_at='2000-01-01'")).n,0);
 await asUser(peer);await assert.rejects(db.exec(`UPDATE public.calls SET started_at='2000-01-01' WHERE id='${call}'`));await db.exec(`UPDATE public.calls SET is_active=false WHERE id='${call}'`);await assert.rejects(db.exec(`UPDATE public.calls SET ended_at='2000-01-01' WHERE id='${call}'`));
 assert.equal((await db.query('SELECT * FROM public.call_signals')).rows.length,0);
 assert.equal((await db.query('SELECT * FROM public.call_participants')).rows.length,1);
});
test('message views use the session identity and count only once',async()=>{
 await asUser(actor);await assert.rejects(db.exec(`SELECT public.record_message_view('${message}','${stranger}')`));
 assert.equal((await value(`SELECT public.record_message_view('${message}','${actor}') AS counted`)).counted,true);
 assert.equal((await value(`SELECT public.record_message_view('${message}','${actor}') AS counted`)).counted,false);
 await db.exec(`SELECT public.increment_view_count('${message}','${actor}')`);
 await owner();assert.equal((await value(`SELECT view_count FROM public.messages WHERE id='${message}'`)).view_count,1);
 await asUser(peer);await assert.rejects(db.exec(`UPDATE public.messages SET view_count=99 WHERE id='${message}'`));await assert.rejects(db.exec(`INSERT INTO public.message_views(message_id,user_id) VALUES('${message}','${peer}')`));
});
test('ordinary users cannot mint balances, score transactions, or premium access',async()=>{
 await asUser(actor);await db.exec(`UPDATE public.study_tokens SET balance=999 WHERE user_id='${actor}'`);assert.equal((await value(`SELECT balance FROM public.study_tokens WHERE user_id='${actor}'`)).balance,5);
 await assert.rejects(db.exec(`INSERT INTO public.study_tokens(user_id,balance) VALUES('${actor}',999)`));await assert.rejects(db.exec(`INSERT INTO public.token_transactions(user_id,amount,activity_type) VALUES('${actor}',999,'game_score_fake')`));await assert.rejects(db.exec(`INSERT INTO public.premium_unlocks(user_id,can_see_likes) VALUES('${actor}',true)`));
});
test('media upload ownership and file enumeration are user-bound',async()=>{
 await asUser(actor);await assert.rejects(db.exec(`INSERT INTO storage.objects(bucket_id,owner_id,name) VALUES('chat-media','${peer}','${peer}/file')`));await db.exec(`INSERT INTO storage.objects(bucket_id,owner_id,name) VALUES('chat-media','${actor}','${actor}/file')`);
 assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length,1);await asUser(peer);assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length,0);
});

test('self-referrals cannot mint tokens; legitimate referrals retain their reward',async()=>{
 await owner();await db.exec(`INSERT INTO public.study_tokens(user_id,balance) VALUES('${peer}',10)`);
 await asUser(actor);await assert.rejects(db.exec(`INSERT INTO public.user_referrals(referrer_id,referred_id) VALUES('${actor}','${actor}')`));
 await db.exec(`INSERT INTO public.user_referrals(referrer_id,referred_id) VALUES('${peer}','${actor}')`);
 await owner();assert.equal((await value(`SELECT balance FROM public.study_tokens WHERE user_id='${peer}'`)).balance,60);
 assert.equal((await value(`SELECT balance FROM public.study_tokens WHERE user_id='${actor}'`)).balance,5);
});
test('cancelled schedules are private to administrators, active schedules remain visible',async()=>{
 await owner();await db.exec(`INSERT INTO public.scheduled_calls(conversation_id,is_cancelled) VALUES('${conv}',true),('${conv}',false)`);
 await asUser(peer);assert.equal((await db.query('SELECT * FROM public.scheduled_calls')).rows.length,1);
 await asUser(actor);assert.equal((await db.query('SELECT * FROM public.scheduled_calls')).rows.length,2);
});
