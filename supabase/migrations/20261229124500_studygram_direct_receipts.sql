begin;
-- Clearing a thread advances the inbox marker but must never count as viewing a
-- message. Only the other direct participant may acknowledge specific messages.
create function public.study_read_direct_messages(ids uuid[]) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or ids is null or cardinality(ids)=0 then return; end if;
 if cardinality(ids)>80 or array_ndims(ids)<>1 then
  raise exception 'Invalid receipt batch' using errcode='22023';
 end if;

 update public.messages m set is_read=true
 from public.conversations c
 where m.id=any(ids) and m.is_read is not true and m.message_type<>'system'
 and c.id=m.conversation_id and c.type='direct' and m.sender_id<>actor
 and public.security_member(actor,c.id) and public.security_member(m.sender_id,c.id)
 and not exists(select from public.conversations parent where parent.linked_discussion_id=c.id)
 and not exists(select from public.conversation_participants p
   where p.conversation_id=c.id and p.user_id not in (actor,m.sender_id))
 and not exists(select from public.study_blocks b where
   (b.user_id=actor and b.blocked_id=m.sender_id) or (b.user_id=m.sender_id and b.blocked_id=actor))
 and not exists(select from study_privacy.inbox_state s where s.owner_id=actor
   and s.chat_id=c.id and s.cleared_at is not null
   and (m.created_at is null or m.created_at<=s.cleared_at));
end$$;
revoke all on function public.study_read_direct_messages(uuid[]) from public,anon;
grant execute on function public.study_read_direct_messages(uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;
