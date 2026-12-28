-- Run once in StudyGram. Preserve the profile table, IDs, foreign keys and existing referral records.
begin;
set local lock_timeout='4s';
create schema study_privacy;
revoke all on schema study_privacy from public, anon, authenticated;
grant usage on schema study_privacy to authenticated;

-- A directory is deliberately separate from the private account record.
create function study_privacy.directory()
returns table(id uuid,user_id uuid,username text,full_name text,avatar_url text,bio text,
 interests text[],study_details jsonb,last_seen timestamptz,is_online boolean,created_at timestamptz,updated_at timestamptz)
language sql stable security definer set search_path='' as $$
 select p.id,p.user_id,p.username::text,p.full_name::text,p.avatar_url::text,p.bio::text,p.interests,
 case when jsonb_typeof(p.study_details)='object' then
  (select jsonb_object_agg(k,v) from jsonb_each(p.study_details) s(k,v)
    where k in ('course','qualification','calendar_year','year_of_study','semester','institution','cohort','language')
      and jsonb_typeof(v) in ('string','number')) end,
 case when p.last_seen>now()-interval '24 hours' then date_trunc('minute',p.last_seen)
      when public.has_user_relationship((select auth.uid()),p.user_id) then p.last_seen end,
 p.is_online,p.created_at,p.updated_at
 from public.profiles p where (select auth.uid()) is not null
 and exists(select 1 from public.profiles me where me.user_id=(select auth.uid()))
$$;
create view public.study_directory with (security_invoker=true,security_barrier=true)
 as select * from study_privacy.directory();
revoke all on public.study_directory from public,anon,authenticated;
grant select on public.study_directory to authenticated;

-- Only full numbers are compared. The server returns matching account IDs, never numbers.
create table study_privacy.search_limits(
 actor uuid primary key references auth.users(id) on delete cascade,
 period timestamptz not null, attempts integer not null);
alter table study_privacy.search_limits enable row level security;
create function study_privacy.match_phones(numbers text[]) returns uuid[]
language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=auth.uid(); total int; normalized text[]; found_ids uuid[];
begin
 if actor_id is null or coalesce(cardinality(numbers),0) not between 1 and 50
    or octet_length(numbers::text)>3000 or exists(
     select 1 from unnest(numbers) n where n is null or n !~ '^[0-9]{7,15}$')
 then raise exception 'Enter up to 50 complete numbers' using errcode='22023'; end if;
 select array_agg(distinct n) into normalized from unnest(numbers) n;
 insert into study_privacy.search_limits as l(actor,period,attempts)
 values(actor_id,date_trunc('hour',now()),cardinality(normalized))
 on conflict(actor) do update set period=excluded.period, attempts=case when l.period=excluded.period
 then l.attempts+excluded.attempts else excluded.attempts end returning attempts into total;
 if total>150 then raise exception 'Phone search limit reached. Try again next hour.' using errcode='P0001'; end if;
 select array_agg(p.user_id) into found_ids from public.profiles p
 where p.user_id<>actor_id and regexp_replace(p.phone_number,'[^0-9]','','g')=any(normalized)
 and not exists(select 1 from public.study_blocks b where (b.user_id=actor_id and b.blocked_id=p.user_id)
 or (b.user_id=p.user_id and b.blocked_id=actor_id));
 return coalesce(found_ids,'{}'::uuid[]);
end $$;
create function public.match_study_phones(numbers text[]) returns uuid[]
 language sql security invoker set search_path='' as $$ select study_privacy.match_phones(numbers) $$;

-- Codes are generated on the server. Never accept a client-supplied reward recipient.
create table study_privacy.invites(
 owner_id uuid primary key references auth.users(id) on delete cascade,
 code uuid unique not null default gen_random_uuid());
create table study_privacy.pending(
 account_id uuid primary key references auth.users(id) on delete cascade,
 referrer uuid not null references auth.users(id) on delete cascade,
 check(account_id<>referrer));
alter table study_privacy.invites enable row level security;
alter table study_privacy.pending enable row level security;
revoke all on all tables in schema study_privacy from public,anon,authenticated;
create function study_privacy.my_code() returns uuid
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid;
begin
 if actor is null or not exists(select 1 from public.profiles where user_id=actor) then
  raise exception 'Sign in first' using errcode='42501'; end if;
 insert into study_privacy.invites(owner_id) values(actor) on conflict(owner_id) do nothing;
 select code into result from study_privacy.invites where owner_id=actor;
 return result;
end $$;
create function public.my_study_invite() returns uuid
 language sql security invoker set search_path='' as $$ select study_privacy.my_code() $$;
create function study_privacy.on_signup() returns trigger
 language plpgsql security definer set search_path='' as $$
declare invitation text; sponsor uuid; new_phone text;
begin
 if tg_op='INSERT' then
   new_phone:=new.raw_user_meta_data->>'study_phone';
   if new_phone ~ '^[0-9]{7,15}$' then
    update public.profiles set phone_number=new_phone where user_id=new.id and phone_number is null;
   end if;
   invitation:=new.raw_user_meta_data->>'study_invite';
   if invitation ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    insert into study_privacy.pending(account_id,referrer)
     select new.id,i.owner_id from study_privacy.invites i
     where i.code=invitation::uuid and i.owner_id<>new.id on conflict do nothing;
   end if;
 end if;
 -- Capture happens once at account creation. Later editable metadata is never consulted.
 if new.email_confirmed_at is not null and new.email is not null then
   select referrer into sponsor from study_privacy.pending where account_id=new.id for update;
   if sponsor is not null and exists(select 1 from public.study_tokens where user_id=sponsor) then
    insert into public.user_referrals(referrer_id,referred_id) values(sponsor,new.id)
    on conflict(referred_id) do nothing;
    if found then update public.profiles set referred_by=sponsor where user_id=new.id; end if;
    delete from study_privacy.pending where account_id=new.id;
   end if;
 end if;
 return new;
exception when others then
 raise warning 'StudyGram optional signup fields deferred (%)',sqlstate;
 return new;
end $$;
-- Alphabetically follows on_auth_user_created, which installs the profile and initial tokens.
create trigger zz_study_signup after insert or update of email_confirmed_at on auth.users
 for each row execute function study_privacy.on_signup();
revoke all on all functions in schema study_privacy from public,anon,authenticated;
grant execute on function study_privacy.directory(),study_privacy.my_code(),study_privacy.match_phones(text[]) to authenticated;
revoke all on function public.match_study_phones(text[]), public.my_study_invite() from public,anon,authenticated;
grant execute on function public.match_study_phones(text[]), public.my_study_invite() to authenticated;
notify pgrst,'reload schema';
commit;
