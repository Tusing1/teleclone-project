-- One per-user inbox. No changes to existing conversations, history, or grants on shared tables.
begin;
set local lock_timeout='4s';
create table study_privacy.inbox_state(
 owner_id uuid references auth.users(id) on delete cascade,
 chat_id uuid references public.conversations(id) on delete cascade,
 cleared_at timestamptz, read_at timestamptz, hidden boolean not null default false,
 archived boolean, primary key(owner_id,chat_id)
);
alter table study_privacy.inbox_state enable row level security;
revoke all on study_privacy.inbox_state from public,anon,authenticated;
grant select on study_privacy.inbox_state to authenticated;
create policy "Read own inbox settings" on study_privacy.inbox_state for select to authenticated
using (owner_id=(select auth.uid()));
create index if not exists study_inbox_latest on public.messages(conversation_id,created_at desc,id desc);
create index if not exists study_inbox_members on public.conversation_participants(user_id,conversation_id);

create function study_privacy.inbox_change(chats uuid[],operation text) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();stamp timestamptz:=statement_timestamp();
begin
 if actor is null or coalesce(cardinality(chats),0) not between 1 and 100
 or operation is null or operation not in ('clear','show','read','archive','unarchive')
 or exists(select from unnest(chats) x where not exists(
  select from public.conversation_participants p where p.conversation_id=x and p.user_id=actor
  and public.is_conversation_member(actor,x)))
 then raise exception 'Invalid inbox operation' using errcode='42501';end if;
 insert into study_privacy.inbox_state as s(owner_id,chat_id,cleared_at,read_at,hidden,archived)
 select distinct actor,x,case when operation='clear' then stamp end,
 case when operation in ('read','clear') then stamp end,operation='clear',
 case when operation='archive' then true when operation in ('unarchive','clear') then false end
 from unnest(chats) x
 on conflict(owner_id,chat_id) do update set
 cleared_at=greatest(s.cleared_at,excluded.cleared_at),
 read_at=greatest(s.read_at,excluded.read_at),
 hidden=case when operation='clear' then true when operation='show' then false else s.hidden end,
 archived=coalesce(excluded.archived,s.archived);
end $$;
create function public.study_inbox_change(chats uuid[],operation text) returns void
language sql security invoker set search_path='' as $$ select study_privacy.inbox_change(chats,operation) $$;

-- Acceptance and creating a direct chat share a transaction. Always serialize the same pair.
create function study_privacy.direct_chat(peer uuid,request_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();chat uuid;request_state text;
begin
 if actor is null or peer is null or peer=actor then raise exception 'Invalid peer' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(least(actor,peer)::text||greatest(actor,peer)::text,0));
 if exists(select from public.study_blocks b where (b.user_id=actor and b.blocked_id=peer)
      or (b.user_id=peer and b.blocked_id=actor))
 then raise exception 'Chat unavailable' using errcode='42501';end if;
 if request_id is not null then
   select f.status into request_state from public.friend_requests f where f.id=request_id
    and f.sender_id=peer and f.receiver_id=actor for update;
   if request_state is null or request_state not in ('pending','accepted') then
     raise exception 'Request unavailable' using errcode='42501'; end if;
   if request_state='pending' then
     update public.friend_requests set status='accepted',responded_at=now() where id=request_id;
   end if;
 end if;
 select c.id into chat from public.conversations c
 join public.conversation_participants a on a.conversation_id=c.id and a.user_id=actor
 join public.conversation_participants b on b.conversation_id=c.id and b.user_id=peer
 where c.type='direct' and public.is_conversation_member(actor,c.id)
 and (select count(*) from public.conversation_participants p where p.conversation_id=c.id)=2
 order by c.created_at,c.id limit 1;
 if chat is null then
   if not exists(select from public.friend_requests f where f.status='accepted'
      and ((f.sender_id=peer and f.receiver_id=actor) or (f.sender_id=actor and f.receiver_id=peer)))
     and not (exists(select from public.user_swipes where swiper_id=actor and swiped_id=peer and direction='right')
       and exists(select from public.user_swipes where swiper_id=peer and swiped_id=actor and direction='right'))
   then raise exception 'Connect first' using errcode='42501';end if;
   insert into public.conversations(type,created_by) values('direct',actor) returning id into chat;
   insert into public.conversation_participants(conversation_id,user_id,role)
    values(chat,actor,'member'),(chat,peer,'member');
 end if;
 update study_privacy.inbox_state set hidden=false,archived=false where owner_id=actor and chat_id=chat;
 return chat;
end $$;
create function public.study_direct_chat(peer uuid,request_id uuid default null) returns uuid
language sql security invoker set search_path='' as $$ select study_privacy.direct_chat(peer,request_id) $$;

-- Keep normal row policies in force. Return one bounded preview per membership, never message histories.
create function public.study_inbox() returns jsonb language sql stable security invoker set search_path='' as $$
 with me as (select auth.uid() uid), mine as materialized (
   select c.*,s.cleared_at,s.read_at,s.hidden,coalesce(s.archived,c.is_archived,false) archived
   from me join public.conversation_participants cp on cp.user_id=me.uid
   join public.conversations c on c.id=cp.conversation_id
   left join study_privacy.inbox_state s on s.owner_id=me.uid and s.chat_id=c.id
 ), people as materialized (
   select d.user_id,d.username,d.full_name,d.avatar_url,d.last_seen,d.id from public.study_directory d
 ), members as (
   select p.conversation_id,jsonb_agg(to_jsonb(p)||jsonb_build_object('profile',to_jsonb(d)) order by p.user_id) participants
   from public.conversation_participants p join mine c on p.conversation_id=c.id
   left join people d on d.user_id=p.user_id group by p.conversation_id
 )
 select coalesce(jsonb_agg((to_jsonb(c)-'read_at'-'archived')||jsonb_build_object(
   'participants',m.participants,'is_archived',c.archived,'hidden',coalesce(c.hidden,false) and msg.id is null,
   'lastMessage',to_jsonb(msg),'unreadCount',case when msg.id is null then 0 else
    (select count(*) from public.messages u where u.conversation_id=c.id and u.sender_id<>(select uid from me)
      and u.created_at>coalesce(greatest(c.cleared_at,c.read_at),'-infinity'::timestamptz)
      and (c.read_at is not null or not u.is_read)) end
 )),'[]'::jsonb)
 from mine c join members m on m.conversation_id=c.id
 left join lateral (select x.id,x.conversation_id,x.sender_id,x.message_type,x.is_encrypted,x.created_at,
    case when x.is_encrypted then null else left(x.content,120) end content
    from public.messages x where x.conversation_id=c.id and x.created_at>coalesce(c.cleared_at,'-infinity'::timestamptz)
    order by x.created_at desc,x.id desc limit 1) msg on true
$$;
revoke all on function study_privacy.inbox_change(uuid[],text),study_privacy.direct_chat(uuid,uuid),
 public.study_inbox_change(uuid[],text),public.study_direct_chat(uuid,uuid),public.study_inbox() from public,anon,authenticated;
grant execute on function study_privacy.inbox_change(uuid[],text),study_privacy.direct_chat(uuid,uuid),
 public.study_inbox_change(uuid[],text),public.study_direct_chat(uuid,uuid),public.study_inbox() to authenticated;
notify pgrst,'reload schema';
commit;
