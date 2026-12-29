-- StudyGram 2.0. No replacement of existing profiles, links, messages or files.
begin;
set local lock_timeout='4s';
create table study_privacy.quizzes(
 owner_id uuid primary key references auth.users(id) on delete cascade,
 code uuid unique not null default gen_random_uuid(), items jsonb not null,
 cutoff smallint not null check(cutoff between 1 and 6), expires timestamptz not null
);
create table study_privacy.quiz_results(
 owner_id uuid references auth.users(id) on delete cascade,
 guest uuid references auth.users(id) on delete cascade, code uuid not null,
 passed boolean not null, attempted timestamptz not null default now(),
 primary key (owner_id,guest),check(owner_id<>guest)
);
create index quiz_results_guest on study_privacy.quiz_results(guest,attempted);
create table study_privacy.quiz_requests(
 request_id uuid primary key references public.friend_requests(id) on delete cascade
);
create table study_privacy.connect_reports(
 reporter uuid references auth.users(id) on delete cascade,
 subject uuid references auth.users(id) on delete cascade,
 source text not null check(source in ('profile','request','quiz')),
 reason text not null check(reason in ('spam','harassment','profile','safety')),
 created_at timestamptz not null default now(),
 primary key(reporter,subject,source),check(reporter<>subject)
);
create index connect_reports_subject on study_privacy.connect_reports(subject);
alter table study_privacy.quizzes enable row level security;
alter table study_privacy.quiz_results enable row level security;
alter table study_privacy.quiz_requests enable row level security;
alter table study_privacy.connect_reports enable row level security;
revoke all on study_privacy.quizzes,study_privacy.quiz_results,study_privacy.quiz_requests,study_privacy.connect_reports from public,anon,authenticated;

-- The definer is confined to the existing non-API schema. It never trusts an actor or score from a client.
create function study_privacy.connect_v2(op text, args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 a uuid:=auth.uid(); b uuid; q study_privacy.quizzes%rowtype;
 prior study_privacy.quiz_results%rowtype;
 ids int[]:='{}'; opts int[]; item jsonb; x jsonb;
 idx int; pos int:=0; hits int:=0; threshold int;
 state text; req uuid; result jsonb; kind text; card jsonb;
begin
 if a is null or not exists(select from public.profiles where user_id=a) then
   raise exception 'Please sign in' using errcode='42501';
 end if;
 if args is null or jsonb_typeof(args)<>'object' or octet_length(args::text)>4096 or op is null then
   raise exception 'Invalid submission' using errcode='22023';
 end if;
 if op='requests' then
   select jsonb_build_object('incoming',coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,'sender_id',r.sender_id,'created_at',r.created_at,'message',r.message,
    'quiz',qr.request_id is not null,'sender_profile',jsonb_build_object('username',p.username,'full_name',p.full_name,'avatar_url',p.avatar_url)
    ) order by r.created_at desc),'[]'::jsonb),'total',coalesce(max(r.total),0))
   into result from (
    select f.id,f.sender_id,f.created_at,f.message,count(*) over() total from public.friend_requests f
    where f.receiver_id=a and f.status='pending' and not exists(
      select from public.study_blocks t where (t.user_id=a and t.blocked_id=f.sender_id) or (t.blocked_id=a and t.user_id=f.sender_id))
    order by f.created_at desc,f.id limit 100
   ) r join public.profiles p on p.user_id=r.sender_id
   left join study_privacy.quiz_requests qr on qr.request_id=r.id;
   return result||jsonb_build_object('sent',coalesce((select jsonb_agg(f.receiver_id) from public.friend_requests f where f.sender_id=a and f.status='pending'),'[]'::jsonb));
 end if;
 if op='decline' then
   update public.friend_requests set status='rejected',responded_at=now() where id=(args->>'request')::uuid and receiver_id=a and status='pending';
   return jsonb_build_object('ok',found);
 end if;
 if op in ('save','off') then
   perform pg_advisory_xact_lock(hashtextextended('quiz:'||a::text,0));
   select * into q from study_privacy.quizzes where owner_id=a for update;
   if q.code is distinct from (args->>'previous')::uuid then raise exception 'Refresh your quiz';end if;
   if op='off' then
     delete from study_privacy.quizzes where owner_id=a;
     delete from study_privacy.quiz_results where owner_id=a;
     return '{"ok":true}'::jsonb;
   end if;
   if jsonb_typeof(args->'items') is distinct from 'array' or jsonb_array_length(args->'items') not between 3 and 6
     or coalesce((args->'cut')::text,'') !~ '^[1-6]$' then raise exception 'Check the quiz';end if;
   threshold:=(args->>'cut')::int;
   if threshold>jsonb_array_length(args->'items') then raise exception 'Check your cutoff';end if;
   for item in select value from jsonb_array_elements(args->'items') loop
     if coalesce((item->'id')::text,'') !~ '^[0-7]$' or (item-'id'-'choices')<>'{}'::jsonb
      or jsonb_typeof(item->'choices') is distinct from 'array' or jsonb_array_length(item->'choices') not between 1 and 3 then raise exception 'Invalid question';end if;
     idx:=(item->>'id')::int;
     if idx=any(ids) then raise exception 'Duplicate question';end if;
     ids:=array_append(ids,idx);opts:='{}';
     for x in select value from jsonb_array_elements(item->'choices') loop
       if x::text !~ '^[0-3]$' or x::int=any(opts) then raise exception 'Invalid option';end if;
       opts:=array_append(opts,x::int);
     end loop;
   end loop;
   insert into study_privacy.quizzes(owner_id,items,cutoff,expires)
    values(a,args->'items',threshold,now()+interval '7 days')
    on conflict(owner_id) do update set items=excluded.items,cutoff=excluded.cutoff,expires=excluded.expires,code=excluded.code;
   delete from study_privacy.quiz_results where owner_id=a;
 end if;
 if op in ('mine','save') then
   select jsonb_build_object('items',t.items,'cut',t.cutoff,'code',t.code,'expires',t.expires)
     into result from study_privacy.quizzes t where owner_id=a;
   return coalesce(result,'{}'::jsonb);
 end if;
 if op in ('block','report') then
   kind:=args->>'source';
   if kind='request' then
     select sender_id into b from public.friend_requests where id=(args->>'request')::uuid and receiver_id=a and status='pending';
   elsif kind='profile' then
     select owner_id into b from study_privacy.links where code=(args->>'code')::uuid;
   elsif kind='quiz' then
     select owner_id into b from study_privacy.quizzes where code=(args->>'code')::uuid and expires>now();
   end if;
   if b is null or a=b then return null;end if;
   if op='report' then
     insert into study_privacy.connect_reports(reporter,subject,source,reason)
       values(a,b,kind,args->>'reason') on conflict do nothing;
   else
     perform pg_advisory_xact_lock(hashtextextended(least(a,b)::text||greatest(a,b)::text,0));
     insert into public.study_blocks(user_id,blocked_id) values(a,b) on conflict do nothing;
     update public.friend_requests set status='rejected',responded_at=now()
       where status='pending' and ((sender_id=a and receiver_id=b) or (sender_id=b and receiver_id=a));
     delete from study_privacy.quiz_results where (owner_id=a and guest=b) or (guest=a and owner_id=b);
   end if;
   return '{"ok":true}'::jsonb;
 end if;
 if op not in ('view','score','send') then raise exception 'Unknown action';end if;
 select * into q from study_privacy.quizzes where code=(args->>'code')::uuid and expires>now() for share;
 if not found then return null;end if;
 b:=q.owner_id;
 if a=b then return '{"state":"self"}'::jsonb;end if;
 if op<>'view' then perform pg_advisory_xact_lock(hashtextextended(least(a,b)::text||greatest(a,b)::text,0));end if;
 if exists(select from public.study_blocks where (user_id=a and blocked_id=b) or (user_id=b and blocked_id=a)) then return null;end if;
 select case when f.status='pending' and f.receiver_id=a then 'incoming' else f.status end into state
 from public.friend_requests f where (f.sender_id=a and f.receiver_id=b) or (f.sender_id=b and f.receiver_id=a)
 order by (f.status='accepted') desc,(f.status='pending') desc limit 1;
 if state='rejected' then return null;end if;
 select jsonb_build_object('username',p.username) into card from public.profiles p where p.user_id=b;
 if state is not null then return card||jsonb_build_object('state',state);end if;
 select * into prior from study_privacy.quiz_results where owner_id=b and guest=a and code=q.code;
 if op='send' then
   if prior.passed is not true then return null;end if;
   insert into public.friend_requests(sender_id,receiver_id,status) values(a,b,'pending') returning id into req;
   insert into study_privacy.quiz_requests(request_id) values(req);
   return card||'{"state":"pending"}'::jsonb;
 end if;
 if prior.passed or prior.attempted>now()-interval '24 hours' then
   return card||jsonb_build_object('state',case when prior.passed then 'pass' else 'miss' end);
 end if;
 if op='view' then
   return card||jsonb_build_object('state','ready','questions',(select jsonb_agg(e->'id' order by n) from jsonb_array_elements(q.items) with ordinality as a1(e,n)));
 end if;
 if jsonb_typeof(args->'answers') is distinct from 'array' or jsonb_array_length(args->'answers')<>jsonb_array_length(q.items)
 then raise exception 'Finish all questions';end if;
 perform pg_advisory_xact_lock(hashtextextended('answers:'||a::text,0));
 if (select count(*) from study_privacy.quiz_results where guest=a and attempted>now()-interval '1 hour')>=30 then
   raise exception 'Try again later';end if;
 for item in select value from jsonb_array_elements(q.items) loop
   x:=args->'answers'->pos;
   if x::text !~ '^[0-3]$' then raise exception 'Check your answers';end if;
   if (item->'choices') @> jsonb_build_array(x) then hits:=hits+1;end if;
   pos:=pos+1;
 end loop;
 insert into study_privacy.quiz_results(owner_id,guest,code,passed) values(b,a,q.code,hits>=q.cutoff)
   on conflict(owner_id,guest) do update set passed=excluded.passed,code=excluded.code,attempted=now();
 return card||jsonb_build_object('state',case when hits>=q.cutoff then 'pass' else 'miss' end);
end $$;
create function public.study_connect(op text,args jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$select study_privacy.connect_v2(op,args)$$;
revoke all on function study_privacy.connect_v2(text,jsonb),public.study_connect(text,jsonb) from public,anon,authenticated;
grant execute on function study_privacy.connect_v2(text,jsonb),public.study_connect(text,jsonb) to authenticated;

-- Transfer references only. Resolve the URLs against current message RLS on both devices.
create table study_privacy.download_moves(
 owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
 ids uuid[] not null check(cardinality(ids) between 1 and 500),
 expires timestamptz not null default now()+interval '7 days'
);
alter table study_privacy.download_moves enable row level security;
revoke all on study_privacy.download_moves from public,anon,authenticated;
grant select,delete,insert(ids) on study_privacy.download_moves to authenticated;
create policy "Read own current move" on study_privacy.download_moves for select to authenticated using(owner_id=(select auth.uid()) and expires>now());
create policy "Remove my transfer" on study_privacy.download_moves for delete to authenticated using(owner_id=(select auth.uid()));
create policy "Create my transfer" on study_privacy.download_moves for insert to authenticated with check(owner_id=(select auth.uid()));
create function public.study_move_files(op text, originals text[] default '{}') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare a uuid:=auth.uid(); pick uuid[]; until_date timestamptz;
begin
 if a is null then raise exception 'Please sign in' using errcode='42501';end if;
 if op='prepare' then
   if cardinality(originals) not between 1 and 500 or octet_length(originals::text)>200000 then raise exception 'Select up to 500 downloads';end if;
   select array_agg(id) into pick from (
    select distinct on(m.file_url) m.id from public.messages m where m.file_url=any(originals)
    and m.file_url ~ '^https://plhzfgfrlxywxaccewyh\.supabase\.co/storage/v1/object/(public/chat-media|authenticated/study-files)/[a-zA-Z0-9_./%-]+$'
    order by m.file_url,m.created_at desc,m.id
   ) matches;
   if pick is null then return '{"unavailable":true}'::jsonb;end if;
   delete from study_privacy.download_moves;
   insert into study_privacy.download_moves(ids) values(pick);
 elsif op='clear' then
   delete from study_privacy.download_moves;
   return '{}'::jsonb;
 elsif op is distinct from 'list' then raise exception 'Invalid action';end if;
 select ids,expires into pick,until_date from study_privacy.download_moves where owner_id=a and expires>now();
 if pick is null then return '{}'::jsonb;end if;
 return jsonb_build_object('expires',until_date,'count',cardinality(pick),'files',coalesce((
  select jsonb_agg(jsonb_build_object('url',m.file_url,'name',m.file_name,'size',m.file_size,'id',m.id) order by m.created_at desc)
  from public.messages m where m.id=any(pick) and m.file_url ~ '^https://plhzfgfrlxywxaccewyh\.supabase\.co/storage/v1/object/(public/chat-media|authenticated/study-files)/[a-zA-Z0-9_./%-]+$'
 ),'[]'::jsonb));
end $$;
revoke all on function public.study_move_files(text,text[]) from public,anon;
grant execute on function public.study_move_files(text,text[]) to authenticated;
-- Keep expiry effective independently of scheduled housekeeping.
do $$
begin
 if position('pg_cron' in current_setting('shared_preload_libraries',true))>0
    and current_setting('cron.database_name',true)=current_database() then
   create extension if not exists pg_cron with schema pg_catalog;
 end if;
 if exists(select 1 from pg_extension where extname='pg_cron') then
   perform cron.schedule('studygram-connect-expiry','17 * * * *',
     'delete from study_privacy.download_moves where expires<=now(); delete from study_privacy.quiz_results where attempted<=now()-interval ''7 days''');
 end if;
end $$;
notify pgrst,'reload schema';
commit;
