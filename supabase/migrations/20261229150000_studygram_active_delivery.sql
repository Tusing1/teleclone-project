begin;
set local lock_timeout='4s';
-- Keep the original delivery proof, ticket, TTL, block and membership checks.
-- Evaluate current bans, including a parent channel, both at enqueue and at claim.
create or replace function study_delivery.enqueue() returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid; k text; batch uuid[]; ticket uuid;
begin
 if tg_table_name='messages' then
   if new.message_type='system' then return new; end if;
   k:='message'; actor:=new.sender_id;
 else
   actor:=new.started_by;
   if tg_op='UPDATE' then
     if not old.is_active or new.is_active then return new; end if;
     k:='ended';
   elsif new.is_active then k:='call'; else return new; end if;
 end if;
 if not exists(select 1 from public.conversation_participants where user_id=actor and conversation_id=new.conversation_id)
 or (k<>'ended' and actor is distinct from auth.uid()) then return new; end if;
 delete from study_delivery.pending where expires<now();
 for batch in
   select array_agg(x.id) from (
    select d.id,row_number() over(order by d.id) as pos from public.android_devices d
    join public.conversation_participants p on p.user_id=d.user_id
    where p.conversation_id=new.conversation_id and d.user_id<>actor
    and public.security_member(d.user_id,new.conversation_id) and d.updated_at>now()-interval '60 days'
    and not exists(select 1 from public.study_blocks b where (b.user_id=actor and b.blocked_id=d.user_id)
      or (b.user_id=d.user_id and b.blocked_id=actor))
   ) x group by (x.pos-1)/32
 loop
  insert into study_delivery.pending(kind,event,conversation,actor,devices,expires)
   values(k,new.id,new.conversation_id,actor,batch,now()+case when k='message' then interval '1 hour' else interval '45 seconds' end)
   returning id into ticket;
  perform net.http_post(url:='https://studygram-android-push.juliustusing1.workers.dev/deliver',
    body:=jsonb_build_object('delivery',ticket),timeout_milliseconds:=15000);
 end loop;
 return new;
exception when others then
 raise warning 'StudyGram push enqueue failure (%)',sqlstate;
 return new;
end $$;

create or replace function study_delivery.claim(delivery uuid,proof text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare t study_delivery.pending; result jsonb;
begin
 if length(proof) is distinct from 64 or encode(sha256(convert_to(proof,'UTF8')),'hex') is distinct from
 '096c63bca18d8695701398a43c15a1d456621c5c42d8cc0d7c5bedc664f35a59' then
   raise exception 'Unauthorized sender' using errcode='42501';
 end if;
 delete from study_delivery.pending where id=delivery returning * into t;
 if not found or t.expires<=clock_timestamp() then return '[]'::jsonb; end if;
 if t.kind='message' then
  if not exists(select 1 from public.messages where id=t.event and conversation_id=t.conversation and sender_id=t.actor)
   then return '[]'::jsonb; end if;
 elsif not exists(select 1 from public.calls where id=t.event and conversation_id=t.conversation
   and started_by=t.actor and is_active=(t.kind='call')) then return '[]'::jsonb; end if;
 select jsonb_agg(jsonb_build_object('token',d.token,'recipient',d.user_id,'conversation',t.conversation,'event',t.event,
   'kind',t.kind,'ttl',floor(extract(epoch from (t.expires-clock_timestamp())))))
 into result from public.android_devices d
 where d.id=any(t.devices) and d.user_id<>t.actor
 and public.security_member(d.user_id,t.conversation)
 and (t.kind='ended' or public.security_member(t.actor,t.conversation))
 and exists(
 select 1 from public.conversation_participants p where p.conversation_id=t.conversation and p.user_id=d.user_id)
 and not exists(select 1 from public.study_blocks b where (b.user_id=t.actor and b.blocked_id=d.user_id)
 or (b.user_id=d.user_id and b.blocked_id=t.actor));
 return coalesce(result,'[]'::jsonb);
end $$;

-- The browser push sender can check a batch immediately before resolving subscriptions.
create function public.study_active_alert_recipients(room uuid, candidates uuid[])
returns table(user_id uuid) language sql stable security definer set search_path='' as $$
 select distinct p.user_id from public.conversation_participants p
 where p.conversation_id=room and p.user_id=any(candidates)
 and cardinality(candidates) between 1 and 100
 and public.security_member(p.user_id,room)
$$;
revoke all on function public.study_active_alert_recipients(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.study_active_alert_recipients(uuid,uuid[]) to service_role;
notify pgrst,'reload schema';
commit;
