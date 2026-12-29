begin;
grant usage on schema study_privacy to authenticated;
-- Keep existing memberships, invite codes and files. Enforce authority at write time.
create or replace function public.conversation_actor_role(target_conversation uuid)
returns text language sql stable security definer set search_path='' as $$
 select p.role from public.conversation_participants p where p.user_id=auth.uid()
 and p.conversation_id=target_conversation and public.security_member(auth.uid(),target_conversation) limit 1
$$;

create function study_privacy.accepted_contact(actor uuid, peer uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select actor=auth.uid() and actor<>peer and exists (
   select from public.friend_requests f where f.status='accepted' and
   ((f.sender_id=actor and f.receiver_id=peer) or (f.receiver_id=actor and f.sender_id=peer))
 ) and not exists (select from public.study_blocks b where
    (b.user_id=actor and b.blocked_id=peer) or (b.user_id=peer and b.blocked_id=actor))
$$;
revoke all on function study_privacy.accepted_contact(uuid,uuid) from public,anon;
grant execute on function study_privacy.accepted_contact(uuid,uuid) to authenticated;

create function public.study_group_contacts() returns table(user_id uuid)
language sql stable security definer set search_path='' as $$
 select distinct u.peer from (select case when f.sender_id=auth.uid() then f.receiver_id else f.sender_id end peer
 from public.friend_requests f where f.status='accepted' and auth.uid() in (f.sender_id,f.receiver_id)) u
 where study_privacy.accepted_contact(auth.uid(),u.peer)
$$;
revoke all on function public.study_group_contacts() from public,anon;
grant execute on function public.study_group_contacts() to authenticated;

create function study_privacy.may_add_member(room uuid, peer uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.conversation_actor_role(room)='owner' and study_privacy.accepted_contact(auth.uid(),peer)
 and exists (select from public.conversations c where c.id=room and c.type in ('channel','group'))
 and not exists(select from public.channel_banned_users b where b.conversation_id=room and b.user_id=peer)
 and not exists(select from public.conversations c where c.linked_discussion_id=room)
$$;
revoke all on function study_privacy.may_add_member(uuid,uuid) from public,anon;
grant execute on function study_privacy.may_add_member(uuid,uuid) to authenticated;

-- Clients cannot bootstrap a role, add a third person to a direct chat,
-- promote an administrator or move a membership to another channel.
alter policy "Conversation admins can add members" on public.conversation_participants
with check (role='member' and study_privacy.may_add_member(conversation_id,user_id));
alter policy "Conversation admins can manage member roles" on public.conversation_participants
using (public.conversation_actor_role(conversation_id)='owner' and role<>'owner' and user_id<>auth.uid())
with check (public.conversation_actor_role(conversation_id)='owner' and role in ('member','admin') and user_id<>auth.uid());
alter policy "Members can leave or admins can remove members" on public.conversation_participants
using (user_id=auth.uid() or (role<>'owner' and public.conversation_actor_role(conversation_id)='owner'));
revoke update on public.conversation_participants from public,anon,authenticated;
grant update(role) on public.conversation_participants to authenticated;

-- Account and channel creation go through verified handlers. Only a newly
-- created empty group controlled by the channel owner can become a discussion.
revoke insert on public.conversations from public,anon,authenticated;
alter policy "Admins can delete their conversations" on public.conversations
using(public.conversation_actor_role(id)='owner');
alter policy "Admins can update their conversations" on public.conversations
using(public.conversation_actor_role(id) in ('owner','admin'))
with check(public.conversation_actor_role(id) in ('owner','admin'));
create function study_privacy.guard_room() returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if tg_op='UPDATE' then
  if (new.created_by,new.id,new.type,new.created_at) is distinct from (old.created_by,old.id,old.type,old.created_at) then
   raise exception 'Conversation identity is fixed' using errcode='42501';
  end if;
  if actor is not null and (new.name,new.description,new.avatar_url,new.linked_discussion_id,new.is_archived)
     is distinct from (old.name,old.description,old.avatar_url,old.linked_discussion_id,old.is_archived)
     and public.conversation_actor_role(old.id) is distinct from 'owner' then
   raise exception 'Owner required' using errcode='42501';
  end if;
  if new.linked_discussion_id is not distinct from old.linked_discussion_id then return new;end if;
  if old.linked_discussion_id is not null and new.linked_discussion_id is not null then
   raise exception 'Unlink the discussion first' using errcode='42501';
  end if;
 end if;
 if new.linked_discussion_id is null then return new;end if;
 if new.type is distinct from 'channel' or new.created_by is null or new.id=new.linked_discussion_id
    or (actor is not null and actor<>new.created_by) then raise exception 'Invalid discussion owner' using errcode='42501';end if;
 perform 1 from public.conversations d where d.id=new.linked_discussion_id and d.type='group' and d.created_by=new.created_by
 and d.linked_discussion_id is null for update;
 if not found or not exists(select from public.conversation_participants p where p.conversation_id=new.linked_discussion_id
    and p.user_id=new.created_by and p.role='owner')
 or exists(select from public.conversation_participants p where p.conversation_id=new.linked_discussion_id and p.user_id<>new.created_by)
 or exists(select from public.messages m where m.conversation_id=new.linked_discussion_id)
 or exists(select from public.conversations c where c.linked_discussion_id=new.linked_discussion_id) then
   raise exception 'A new dedicated discussion is required' using errcode='42501';
 end if;
 return new;
end$$;
revoke all on function study_privacy.guard_room() from public,anon,authenticated;
create trigger study_guard_room before insert or update on public.conversations for each row execute function study_privacy.guard_room();
create unique index study_unique_discussion on public.conversations(linked_discussion_id) where linked_discussion_id is not null;
revoke update on public.conversations from public,anon,authenticated;
grant update(name,description,avatar_url,linked_discussion_id,is_archived,pinned_message_id,updated_at) on public.conversations to authenticated;

-- Remove only the mirrored membership on future channel departures.
create function study_privacy.leave_discussion() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from public.conversation_participants p using public.conversations c
 where c.id=old.conversation_id and c.type='channel' and c.linked_discussion_id=p.conversation_id
 and p.user_id=old.user_id;
 return old;
end$$;
revoke all on function study_privacy.leave_discussion() from public,anon,authenticated;
create trigger study_leave_discussion after delete on public.conversation_participants for each row execute function study_privacy.leave_discussion();

alter policy "Admins can delete messages in their conversations" on public.messages
using(public.conversation_actor_role(conversation_id) in ('admin','owner'));
create policy "Require current membership for message reads" on public.messages as restrictive for select to authenticated
using(public.is_conversation_member((select auth.uid()),conversation_id));
create policy "Require current membership for message edits" on public.messages as restrictive for update to authenticated
using(public.is_conversation_member((select auth.uid()),conversation_id)) with check(public.is_conversation_member((select auth.uid()),conversation_id));
create policy "Require current membership for message deletion" on public.messages as restrictive for delete to authenticated
using(public.is_conversation_member((select auth.uid()),conversation_id));
create policy "Require current membership for posting" on public.messages as restrictive for insert to authenticated
with check(public.is_conversation_member((select auth.uid()),conversation_id));
alter policy "Members can view invite links" on public.channel_invite_links using(public.conversation_actor_role(conversation_id) in ('owner','admin'));
alter policy "Admins can create invite links" on public.channel_invite_links with check
 (public.conversation_actor_role(conversation_id) in ('owner','admin') and created_by=auth.uid() and coalesce(uses_count,0)=0);
alter policy "Admins can update invite links" on public.channel_invite_links using(public.conversation_actor_role(conversation_id) in ('owner','admin'))
 with check(public.conversation_actor_role(conversation_id) in ('owner','admin'));
alter policy "Admins can delete invite links" on public.channel_invite_links using(public.conversation_actor_role(conversation_id) in ('owner','admin'));
revoke update on public.channel_invite_links from public,anon,authenticated;
grant update(name,max_uses,expires_at,is_active) on public.channel_invite_links to authenticated;
alter policy "Admins can create scheduled calls" on public.scheduled_calls with check
 (created_by=auth.uid() and public.conversation_actor_role(conversation_id) in ('owner','admin'));
alter policy "Admins can update scheduled calls" on public.scheduled_calls using(public.conversation_actor_role(conversation_id) in ('owner','admin'))
 with check(public.conversation_actor_role(conversation_id) in ('owner','admin'));
alter policy "Admins can delete scheduled calls" on public.scheduled_calls using(public.conversation_actor_role(conversation_id) in ('owner','admin'));
revoke update on public.scheduled_calls from public,anon,authenticated;
grant update(title,description,scheduled_at,call_type,is_cancelled) on public.scheduled_calls to authenticated;
create policy "Only active owners can manage bans" on public.channel_banned_users as restrictive for all to authenticated
using(public.conversation_actor_role(conversation_id)='owner' or user_id=auth.uid())
with check(public.conversation_actor_role(conversation_id)='owner' and user_id<>auth.uid() and banned_by=auth.uid());
create policy "Only owners can lift bans" on public.channel_banned_users as restrictive for delete to authenticated
using(public.conversation_actor_role(conversation_id)='owner');

-- Timestamps use the server clock. A mute or a host action must not
-- rewrite a join time. A new join resets the time after a real departure.
create function study_privacy.stamp_event() returns trigger language plpgsql set search_path='' as $$
begin
 if auth.uid() is null then return new;end if;
 if tg_table_name='messages' then
  if tg_op='INSERT' then new.created_at:=statement_timestamp();
  else
   if (new.id,new.sender_id,new.conversation_id) is distinct from (old.id,old.sender_id,old.conversation_id) then
    raise exception 'Message identity is fixed' using errcode='42501';
   end if;
   new.created_at:=old.created_at;
  end if;
 else
  if tg_op='INSERT' then new.joined_at:=statement_timestamp();new.left_at:=null;
  else
   if new.id<>old.id or ((new.left_at is null)<>(old.left_at is null) and auth.uid()<>old.user_id and new.left_at is null)
    then raise exception 'Invalid attendance change' using errcode='42501'; end if;
   new.joined_at:=case when old.left_at is not null and new.left_at is null then statement_timestamp() else old.joined_at end;
   if new.left_at is not null then new.left_at:=coalesce(old.left_at,statement_timestamp());end if;
  end if;
 end if;
 return new;
end$$;
revoke all on function study_privacy.stamp_event() from public,anon,authenticated;
create trigger study_stamp_message before insert or update on public.messages for each row execute function study_privacy.stamp_event();
create trigger a_study_stamp_attendance before insert or update on public.call_participants for each row execute function study_privacy.stamp_event();
create policy "Call controls require membership" on public.call_participants as restrictive for update to authenticated
using (user_id=auth.uid() or exists(select from public.calls c where c.id=call_id and public.is_conversation_member(auth.uid(),c.conversation_id)))
with check (user_id=auth.uid() or exists(select from public.calls c where c.id=call_id and public.is_conversation_member(auth.uid(),c.conversation_id)));

create policy "Only active administrators can view invite uses" on public.invite_link_uses as restrictive for select to authenticated
using(exists(select from public.channel_invite_links l where l.id=invite_link_id and public.conversation_actor_role(l.conversation_id) in ('owner','admin')));
-- No app feature writes roles or financial records. Trusted routines and the
-- account administrator retain their existing backend-only access.
revoke insert,update,delete,truncate on public.user_roles,public.study_tokens,public.token_transactions,public.premium_unlocks from public,anon,authenticated;

-- Give clients grouped counts and their own reaction without a roster.
create function public.study_reaction_totals(ids uuid[])
returns table(message_id uuid,emoji text,total bigint,mine boolean)
language sql stable security definer set search_path='' as $$
 select r.message_id,r.emoji,count(*),bool_or(r.user_id=auth.uid())
 from public.message_reactions r join public.messages m on m.id=r.message_id
 where r.message_id=any(ids[1:500]) and public.security_member(auth.uid(),m.conversation_id)
 group by r.message_id,r.emoji
$$;
revoke all on function public.study_reaction_totals(uuid[]) from public,anon;
grant execute on function public.study_reaction_totals(uuid[]) to authenticated;
alter policy "Members can view receipts in their conversations" on public.message_views
 using(user_id=auth.uid() and exists(select from public.messages m where m.id=message_id and public.is_conversation_member(auth.uid(),m.conversation_id)));
create policy "Only own reaction details" on public.message_reactions as restrictive for select to authenticated
 using(user_id=auth.uid() and exists(select from public.messages m where m.id=message_id and public.is_conversation_member(auth.uid(),m.conversation_id)));
create policy "Reactions require membership" on public.message_reactions as restrictive for insert to authenticated
 with check(user_id=auth.uid() and exists(select from public.messages m where m.id=message_id and public.is_conversation_member(auth.uid(),m.conversation_id)));

-- Group creation and all its initial memberships succeed together.
create function public.study_create_room(kind text,title text,details text,peers uuid[],discussion boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); chat uuid; target uuid;
begin
 if actor is null or kind is null or kind not in ('group','channel') or coalesce(length(btrim(title)),0) not between 1 and 200
 or length(details)>2000 or cardinality(peers)>100 or array_ndims(peers)>1
 or exists (select from unnest(peers) u where study_privacy.accepted_contact(actor,u) is not true)
 then raise exception 'Accepted contacts required' using errcode='42501'; end if;
 if kind='channel' and discussion is true then
  insert into public.conversations(type,name,description,created_by) values('group',left(btrim(title)||' Discussion',200),'Discussion group for '||btrim(title),actor) returning id into target;
  insert into public.conversation_participants(conversation_id,user_id,role) values(target,actor,'owner');
 end if;
 insert into public.conversations(type,name,description,created_by,linked_discussion_id)
 values(kind,btrim(title),details,actor,target) returning id into chat;
 insert into public.conversation_participants(conversation_id,user_id,role) values(chat,actor,'owner');
 insert into public.conversation_participants(conversation_id,user_id,role)
 select distinct chat,u,'member' from unnest(peers) u;
 if target is not null then
  insert into public.conversation_participants(conversation_id,user_id,role)
  select distinct target,u,'member' from unnest(peers) u;
 end if;
 return jsonb_build_object('id',chat,'discussionId',target);
end$$;
revoke all on function public.study_create_room(text,text,text,uuid[],boolean) from public,anon;
grant execute on function public.study_create_room(text,text,text,uuid[],boolean) to authenticated;

-- Caller identity comes from the session. Resolve and lock the target inside
-- this transaction. Sync never transfers admin privileges to the discussion.
create function public.study_sync_discussion(room uuid,peer uuid,operation text) returns boolean
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); target uuid; authority text; creator uuid;
begin
 if actor is null or operation is null or operation not in ('add','remove','sync_all')
 or (operation<>'sync_all' and peer is null) then raise exception 'Invalid request' using errcode='42501'; end if;
 select c.linked_discussion_id,c.created_by into target,creator from public.conversations c where c.id=room and c.type='channel' for share;
 if not found then raise exception 'Channel required' using errcode='42501';end if;
 authority:=public.conversation_actor_role(room);
 if authority is null or (authority not in ('owner','admin') and not (operation='add' and peer=actor))
 then raise exception 'Membership required' using errcode='42501';end if;
 if target is null then return true;end if;
 if creator is null or not exists(select from public.conversations d where d.id=target and d.type='group' and d.created_by=creator and d.linked_discussion_id is null)
 then raise exception 'Unavailable discussion' using errcode='42501';end if;
 if operation='remove' then
  if authority<>'owner' or public.security_member(peer,room) then raise exception 'Remove channel membership first' using errcode='42501'; end if;
  delete from public.conversation_participants p where p.conversation_id=target and p.user_id=peer and p.role='member';
  return true;
 end if;
 if operation='add' and (not public.security_member(peer,room) or not public.security_member(peer,target)) then
  raise exception 'Membership required' using errcode='42501';
 end if;
 insert into public.conversation_participants(conversation_id,user_id,role)
 select target,p.user_id,'member' from public.conversation_participants p
 where p.conversation_id=room and (operation='sync_all' or p.user_id=peer)
 and public.security_member(p.user_id,room) and public.security_member(p.user_id,target)
 on conflict(conversation_id,user_id) do nothing;
 return true;
end$$;
revoke all on function public.study_sync_discussion(uuid,uuid,text) from public,anon;
grant execute on function public.study_sync_discussion(uuid,uuid,text) to authenticated;
commit;
