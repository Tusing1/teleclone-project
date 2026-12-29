begin;
set local lock_timeout='4s';
-- Ban checks cover both sides of invitations, at lookup and at redemption.
CREATE OR REPLACE FUNCTION public.get_invite_by_code(invite_code text)
RETURNS SETOF public.channel_invite_links LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
 IF auth.uid() IS NULL THEN RETURN; END IF;
 RETURN QUERY SELECT l.* FROM public.channel_invite_links l
 WHERE l.code = invite_code AND l.is_active AND (l.expires_at IS NULL OR l.expires_at > now())
 AND (l.max_uses IS NULL OR l.uses_count < l.max_uses)
 AND EXISTS (SELECT 1 FROM public.conversation_participants p WHERE p.conversation_id=l.conversation_id AND p.user_id=l.created_by AND p.role IN ('owner','admin'))
 AND NOT EXISTS (SELECT 1 FROM public.channel_banned_users b WHERE b.conversation_id=l.conversation_id AND b.user_id in (auth.uid(),l.created_by));
END $$;
CREATE OR REPLACE FUNCTION public.join_channel_with_invite_code(invite_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE l public.channel_invite_links; actor uuid := auth.uid();
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Sign in to join' USING ERRCODE='42501'; END IF;
 SELECT * INTO l FROM public.channel_invite_links WHERE code=invite_code FOR UPDATE;
 IF l.id IS NULL OR NOT l.is_active OR (l.expires_at IS NOT NULL AND l.expires_at <= now()) OR (l.max_uses IS NOT NULL AND l.uses_count >= l.max_uses)
 OR NOT EXISTS (SELECT 1 FROM public.conversation_participants WHERE conversation_id=l.conversation_id AND user_id=l.created_by AND role IN ('owner','admin'))
 OR EXISTS (SELECT 1 FROM public.channel_banned_users WHERE conversation_id=l.conversation_id AND user_id in (actor,l.created_by))
 THEN RAISE EXCEPTION 'This invitation is unavailable' USING ERRCODE='42501'; END IF;
 IF public.security_member(actor,l.conversation_id) THEN RETURN jsonb_build_object('success',true,'conversation_id',l.conversation_id,'already_member',true); END IF;
 INSERT INTO public.conversation_participants(conversation_id,user_id,role) VALUES(l.conversation_id,actor,'member');
 INSERT INTO public.invite_link_uses(invite_link_id,user_id) VALUES(l.id,actor);
 UPDATE public.channel_invite_links SET uses_count=uses_count+1 WHERE id=l.id;
 RETURN jsonb_build_object('success',true,'conversation_id',l.conversation_id);
END $$;

revoke execute on function public.get_invite_by_code(text),public.join_channel_with_invite_code(text) from public,anon;
grant execute on function public.get_invite_by_code(text),public.join_channel_with_invite_code(text) to authenticated,service_role;

-- The server sets signaling time. No historical rows or call providers change.
create function study_privacy.signal_clock() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then new.created_at:=statement_timestamp();else new.created_at:=old.created_at;end if;
 return new;
end$$;
revoke all on function study_privacy.signal_clock() from public,anon,authenticated;
create trigger study_signal_clock before insert or update of created_at on public.call_signals
 for each row execute function study_privacy.signal_clock();

-- Keep other members' copies and the uploader's file ownership intact.
-- An upload may be shared in more than one room. Any still-visible copy suffices.
alter policy "Require current membership for message reads" on public.messages using (
 public.is_conversation_member((select auth.uid()),conversation_id)
 and not exists(select from study_privacy.inbox_state s where s.owner_id=(select auth.uid())
 and s.chat_id=messages.conversation_id and s.cleared_at is not null
 and (messages.created_at is null or messages.created_at<=s.cleared_at))
);
create or replace function study_privacy.read_attachment(p_name text) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(
    select 1 from public.messages m
    where m.file_url like 'https://plhzfgfrlxywxaccewyh.supabase.co/storage/v1/object/authenticated/study-files/%'
      and m.file_url='https://plhzfgfrlxywxaccewyh.supabase.co/storage/v1/object/authenticated/study-files/'||p_name
      and public.is_conversation_member(auth.uid(),m.conversation_id)
      and not exists(select from study_privacy.inbox_state s where s.owner_id=auth.uid()
       and s.chat_id=m.conversation_id and s.cleared_at is not null
       and (m.created_at is null or m.created_at<=s.cleared_at))
  )
$$;
revoke all on function study_privacy.read_attachment(text) from public,anon;
grant execute on function study_privacy.read_attachment(text) to authenticated;

create or replace function public.study_reaction_totals(ids uuid[])
returns table(message_id uuid,emoji text,total bigint,mine boolean)
language sql stable security definer set search_path='' as $$
 select r.message_id,r.emoji,count(*),bool_or(r.user_id=auth.uid())
 from public.message_reactions r join public.messages m on m.id=r.message_id
 where r.message_id=any(ids[1:500]) and public.security_member(auth.uid(),m.conversation_id)
 and not exists(select from study_privacy.inbox_state s where s.owner_id=auth.uid()
       and s.chat_id=m.conversation_id and s.cleared_at is not null
       and (m.created_at is null or m.created_at<=s.cleared_at))
 group by r.message_id,r.emoji
$$;
revoke all on function public.study_reaction_totals(uuid[]) from public,anon;
grant execute on function public.study_reaction_totals(uuid[]) to authenticated;
commit;
