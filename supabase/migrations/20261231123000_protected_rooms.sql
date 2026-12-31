begin;
set local lock_timeout='4s';
alter table public.conversations add column if not exists protect_content boolean not null default false;
grant update(protect_content) on public.conversations to authenticated;
create or replace function study_privacy.guard_protection() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.protect_content is distinct from old.protect_content and
    (old.type not in ('group','channel') or public.conversation_actor_role(old.id) is distinct from 'owner')
  then raise exception 'Only an active room owner can change content protection' using errcode='42501'; end if;
  return new;
end $$;
revoke all on function study_privacy.guard_protection() from public,anon,authenticated;
drop trigger if exists study_guard_protection on public.conversations;
create trigger study_guard_protection before update of protect_content on public.conversations
for each row execute function study_privacy.guard_protection();

-- Keep existing references readable. Prevent members reusing a protected file
-- outside its room. An independent original in another readable room stays usable.
create or replace function study_privacy.guard_protected_reference() returns trigger
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or new.file_url is null then return new; end if;
 if tg_op='UPDATE' and old.conversation_id=new.conversation_id and old.file_url is not distinct from new.file_url then return new;end if;
 if exists (
    select 1 from public.messages m join public.conversations c on c.id=m.conversation_id
    left join public.conversations parent on parent.linked_discussion_id=c.id
    where m.file_url=new.file_url and m.conversation_id<>new.conversation_id and public.security_member(actor,c.id)
    and ((c.protect_content and coalesce(public.conversation_actor_role(c.id),'') not in ('owner','admin'))
      or (parent.protect_content and coalesce(public.conversation_actor_role(parent.id),'') not in ('owner','admin')))
  ) and not exists (
    select 1 from public.messages own join public.conversations src on src.id=own.conversation_id
    where own.file_url=new.file_url and own.sender_id=actor and not src.protect_content
      and public.security_member(actor,src.id)
      and not exists(select 1 from public.conversations parent where parent.linked_discussion_id=src.id and parent.protect_content)
  ) then raise exception 'Attachment cannot be shared here' using errcode='42501'; end if;
 return new;
end $$;
revoke all on function study_privacy.guard_protected_reference() from public,anon,authenticated;
drop trigger if exists study_guard_protected_reference on public.messages;
create trigger study_guard_protected_reference before insert or update of file_url,conversation_id
on public.messages for each row execute function study_privacy.guard_protected_reference();
commit;
