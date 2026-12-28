-- Retire previous discovery paths without removing historical account or reward data.
begin;
set local lock_timeout='4s';
drop trigger zz_study_signup on auth.users;
alter table public.user_referrals disable trigger on_referral_created_award_tokens;
drop function public.match_study_phones(text[]),public.my_study_invite();
drop function study_privacy.match_phones(text[]),study_privacy.my_code(),study_privacy.on_signup();
revoke insert,update,delete,truncate on public.user_swipes,public.user_matches from public,anon,authenticated;
revoke insert,truncate on public.friend_requests from public,anon,authenticated;
drop policy if exists "Users can send friend requests" on public.friend_requests;

-- Expose only existing relationships. A pending request or shared space discloses identity only.
create or replace function study_privacy.directory()
returns table(id uuid,user_id uuid,username text,full_name text,avatar_url text,bio text,
 interests text[],study_details jsonb,last_seen timestamptz,is_online boolean,created_at timestamptz,updated_at timestamptz)
language sql stable security definer set search_path='' as $$
 with me as (select auth.uid() actor), connections(peer,close) as (
  select actor,true from me
  union all select case when f.sender_id=actor then f.receiver_id else f.sender_id end,f.status='accepted'
    from public.friend_requests f,me where actor in(f.sender_id,f.receiver_id) and f.status in('pending','accepted')
  union all select case when m.user1_id=actor then m.user2_id else m.user1_id end,true
    from public.user_matches m,me where actor in(m.user1_id,m.user2_id)
  union all select cp.user_id,false from public.conversation_participants cp,me
    where public.is_conversation_member(actor,cp.conversation_id)
 ), peers as (select peer,bool_or(close) as trusted from connections group by peer)
 select p.id,p.user_id,p.username::text,p.full_name::text,p.avatar_url::text,
 case when trusted then p.bio::text end,case when trusted then p.interests end,
 case when trusted and jsonb_typeof(p.study_details)='object' then
  (select jsonb_object_agg(k,v) from jsonb_each(p.study_details) s(k,v)
   where k in ('course','qualification','calendar_year','year_of_study','semester','institution','cohort','language')
   and jsonb_typeof(v) in ('string','number')) end,
 case when trusted then p.last_seen end, trusted and p.is_online,
 case when trusted then p.created_at end,case when trusted then p.updated_at end
 from peers join public.profiles p on p.user_id=peer,me
 where actor is not null and exists(select 1 from public.profiles where user_id=actor)
 and not exists(select 1 from public.study_blocks b where (b.user_id=actor and b.blocked_id=peer)
 or (b.user_id=peer and b.blocked_id=actor))
$$;

create table study_privacy.links(
 owner_id uuid primary key references auth.users(id) on delete cascade,
 code uuid not null unique default gen_random_uuid());
alter table study_privacy.links enable row level security;
revoke all on study_privacy.links from public,anon,authenticated;

create function study_privacy.manage_link(action text) returns uuid
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid;
begin
 if actor is null or not exists(select 1 from public.profiles where user_id=actor) then
  raise exception 'Sign in first' using errcode='42501'; end if;
 case action
 when 'create' then insert into study_privacy.links(owner_id) values(actor) on conflict(owner_id) do nothing;
 when 'rotate' then update study_privacy.links set code=gen_random_uuid() where owner_id=actor;
 when 'revoke' then delete from study_privacy.links where owner_id=actor;
 when 'read' then null;
 else raise exception 'Invalid action' using errcode='22023';
 end case;
 select code into result from study_privacy.links where owner_id=actor;
 return result;
end $$;

create function study_privacy.open_link(link_code uuid,request_connection boolean) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); target uuid; state text; card jsonb;
begin
 if actor is null or not exists(select 1 from public.profiles where user_id=actor) then return null; end if;
 select owner_id into target from study_privacy.links where code=link_code for update;
 if target is null or exists(select 1 from public.study_blocks b where (b.user_id=actor and b.blocked_id=target)
 or (b.user_id=target and b.blocked_id=actor)) then return null; end if;
 select jsonb_build_object('username',username,'name',full_name,'photo',avatar_url) into card
 from public.profiles where user_id=target;
 if card is null then return null; end if;
 if target=actor then return card||jsonb_build_object('state','self'); end if;
 -- Serialize simultaneous requests in either direction.
 if request_connection then perform pg_advisory_xact_lock(hashtextextended(least(target,actor)::text||greatest(target,actor)::text,0)); end if;
 select case when status='pending' and receiver_id=actor then 'incoming' else status end into state
 from public.friend_requests where (sender_id=actor and receiver_id=target) or (sender_id=target and receiver_id=actor)
 order by (status='accepted') desc,(status='pending') desc limit 1;
 if state='rejected' then return null; end if;
 if state is null and request_connection then
  insert into public.friend_requests(sender_id,receiver_id,status) values(actor,target,'pending');
  state:='pending';
 end if;
 return card||jsonb_build_object('state',coalesce(state,'available'));
end $$;
create function public.manage_profile_link(action text) returns uuid
 language sql security invoker set search_path='' as $$ select study_privacy.manage_link(action) $$;
create function public.open_profile_link(link_code uuid,request_connection boolean default false) returns jsonb
 language sql security invoker set search_path='' as $$ select study_privacy.open_link(link_code,request_connection) $$;
revoke all on function study_privacy.manage_link(text),study_privacy.open_link(uuid,boolean),
 public.manage_profile_link(text),public.open_profile_link(uuid,boolean) from public,anon,authenticated;
grant execute on function study_privacy.manage_link(text),study_privacy.open_link(uuid,boolean),
 public.manage_profile_link(text),public.open_profile_link(uuid,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
