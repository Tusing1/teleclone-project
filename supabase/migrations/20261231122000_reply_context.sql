begin;
set local lock_timeout = '4s';
-- A comment's root post is independent of the comment it quotes.
alter table public.messages add column if not exists reply_to_message_id uuid;
create index if not exists messages_reply_target on public.messages(reply_to_message_id) where reply_to_message_id is not null;
create or replace function public.check_study_reply() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if new.reply_to_message_id is distinct from old.reply_to_message_id
       or (old.reply_to_message_id is not null and
        (new.conversation_id is distinct from old.conversation_id or
         new.reply_to_channel_message_id is distinct from old.reply_to_channel_message_id)) then
      raise exception 'Reply context cannot change' using errcode='23514';
    end if;
    return new;
  end if;
  -- The caller must see the target under existing RLS. Do not copy its text.
  if new.reply_to_message_id is not null and not exists (
    select 1 from public.messages m where m.id=new.reply_to_message_id
      and m.id<>new.id and m.conversation_id=new.conversation_id
      and m.reply_to_channel_message_id is not distinct from new.reply_to_channel_message_id
  ) then raise exception 'Reply unavailable in this thread' using errcode='23514'; end if;
  return new;
end $$;
revoke all on function public.check_study_reply() from public,anon,authenticated;
drop trigger if exists study_reply_context on public.messages;
create trigger study_reply_context before insert or update of reply_to_message_id,conversation_id,reply_to_channel_message_id
on public.messages for each row execute function public.check_study_reply();

-- Only classify deliveries after the existing one-time proof and all recipient checks succeed.
create or replace function study_delivery.classified(delivery uuid,proof text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare payload jsonb; category text;
begin
  payload:=study_delivery.claim(delivery,proof);
  if payload->0->>'kind' is distinct from 'message' then return payload; end if;
  select case
    when m.reply_to_channel_message_id is not null and m.reply_to_message_id is not null then 'comment_reply'
    when m.reply_to_channel_message_id is not null then 'comment'
    when m.reply_to_message_id is not null then 'reply'
    when c.type='channel' then 'channel'
    when c.type='direct' then 'direct'
    else 'group' end into category
  from public.messages m join public.conversations c on c.id=m.conversation_id
  where m.id=(payload->0->>'event')::uuid and c.id=(payload->0->>'conversation')::uuid limit 1;
  if category is null then return '[]'::jsonb; end if;
  return (select jsonb_agg(item||jsonb_build_object('category',category)) from jsonb_array_elements(payload) as item);
end $$;
revoke all on function study_delivery.classified(uuid,text) from public,anon,authenticated;
grant execute on function study_delivery.classified(uuid,text) to anon;
create or replace function public.claim_android_delivery(delivery uuid,proof text) returns jsonb
 language sql security invoker set search_path='' as $$ select study_delivery.classified(delivery,proof) $$;
commit;
