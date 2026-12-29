begin;
-- The actor role also checks bans inherited from the parent channel.
alter policy "Admins can add restrictions" on public.discussion_restricted_members
 with check (public.conversation_actor_role(conversation_id) in ('owner','admin') and restricted_by=auth.uid());
alter policy "Admins can update restrictions" on public.discussion_restricted_members
 using (public.conversation_actor_role(conversation_id) in ('owner','admin'))
 with check (public.conversation_actor_role(conversation_id) in ('owner','admin') and restricted_by=auth.uid());
alter policy "Admins can remove restrictions" on public.discussion_restricted_members
 using (public.conversation_actor_role(conversation_id) in ('owner','admin'));
alter policy "Members can view restrictions" on public.discussion_restricted_members
 using (public.conversation_actor_role(conversation_id) in ('owner','admin')
 or (user_id=auth.uid() and public.is_conversation_member(auth.uid(),conversation_id)));

-- Keep older clients compatible while protecting the identity of a restriction.
create function study_privacy.guard_restriction() returns trigger language plpgsql set search_path='' as $$
begin
 if current_user='authenticated' then
  if tg_op='UPDATE' and (new.id,new.user_id,new.conversation_id) is distinct from (old.id,old.user_id,old.conversation_id)
  then raise exception 'Restriction identity is fixed' using errcode='42501';end if;
  if new.restricted_by is distinct from auth.uid() then raise exception 'Moderator must match the session' using errcode='42501';end if;
  if tg_op='INSERT' then new.created_at:=statement_timestamp();else new.created_at:=old.created_at;end if;
 end if;
 return new;
end$$;
revoke all on function study_privacy.guard_restriction() from public,anon,authenticated;
create trigger study_moderator_identity before insert or update on public.discussion_restricted_members
 for each row execute function study_privacy.guard_restriction();

-- Preserve historical flags. Recipients mark chats read on their membership.
create function study_privacy.guard_read_flag() returns trigger language plpgsql set search_path='' as $$
begin
 if current_user='authenticated' then
  if tg_op='INSERT' then new.is_read:=false;else new.is_read:=old.is_read;end if;
 end if;
 return new;
end$$;
revoke all on function study_privacy.guard_read_flag() from public,anon,authenticated;
create trigger study_recipient_read_state before insert or update of is_read on public.messages
 for each row execute function study_privacy.guard_read_flag();
commit;
