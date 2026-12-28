-- StudyGram Android. No changes to existing user rows or existing access policies.
begin;
create extension if not exists pg_net with schema extensions;
create schema study_delivery;
revoke all on schema study_delivery from public,anon,authenticated;
create table public.android_devices (
 id uuid primary key, user_id uuid not null references auth.users on delete cascade,
 token text not null unique check(token ~ '^[a-zA-Z0-9_:-]+$' and length(token) between 32 and 2048),
 updated_at timestamptz not null default now()
);
create index android_devices_owner on public.android_devices(user_id,updated_at);
create table public.study_blocks (
 user_id uuid references auth.users on delete cascade, blocked_id uuid references auth.users on delete cascade,
 created_at timestamptz not null default now(), primary key(user_id,blocked_id), check(user_id<>blocked_id)
);
create index study_blocks_other on public.study_blocks(blocked_id);
create table public.study_reports (
 user_id uuid references auth.users on delete cascade, message_id uuid, reported_id uuid not null,
 reason text not null check(length(trim(reason)) between 1 and 500),
 created_at timestamptz not null default now(), primary key(user_id,message_id), check(user_id<>reported_id)
);
create table public.study_deletion_requests (
 user_id uuid primary key references auth.users on delete cascade, created_at timestamptz not null default now()
);
alter table public.android_devices enable row level security;
alter table public.study_blocks enable row level security;
alter table public.study_reports enable row level security;
alter table public.study_deletion_requests enable row level security;
revoke all on public.android_devices,public.study_blocks,public.study_reports,public.study_deletion_requests from public,anon,authenticated;
grant select,delete,insert(id,user_id,token),update(id,user_id,token) on public.android_devices to authenticated;
grant select,delete,insert(user_id,blocked_id) on public.study_blocks to authenticated;
grant insert(user_id,message_id,reported_id,reason) on public.study_reports to authenticated;
grant insert(user_id),select on public.study_deletion_requests to authenticated;
create policy "Manage own installations" on public.android_devices for all to authenticated
 using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy "Manage own blocks" on public.study_blocks for all to authenticated
 using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy "Report accessible messages" on public.study_reports for insert to authenticated
 with check(user_id=(select auth.uid()) and exists(
 select 1 from public.messages m where m.id=study_reports.message_id and m.sender_id=study_reports.reported_id
 and public.is_conversation_member((select auth.uid()),m.conversation_id)));
create policy "Request own deletion" on public.study_deletion_requests for insert to authenticated
 with check(user_id=(select auth.uid()));
create policy "See own deletion request" on public.study_deletion_requests for select to authenticated
 using(user_id=(select auth.uid()));

create function study_delivery.touch_device() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and (new.id<>old.id or new.user_id<>old.user_id) then raise exception 'Installation mismatch'; end if;
 new.updated_at=now();
 return new;
end $$;
create trigger touch_device before insert or update on public.android_devices for each row execute function study_delivery.touch_device();

create function study_delivery.guard_direct() returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid;
begin
 if tg_table_name='calls' then actor:=new.started_by; else actor:=new.sender_id; end if;
 if exists (select 1 from public.conversations c join public.conversation_participants p on p.conversation_id=c.id
 join public.study_blocks b on ((b.user_id=actor and b.blocked_id=p.user_id) or (b.blocked_id=actor and b.user_id=p.user_id))
 where c.id=new.conversation_id and c.type='direct' and actor=auth.uid()
 and exists(select 1 from public.conversation_participants a where a.user_id=actor and a.conversation_id=c.id))
 then raise exception 'Direct contact unavailable' using errcode='42501'; end if;
 return new;
end $$;
create trigger study_guard_message before insert on public.messages for each row execute function study_delivery.guard_direct();
create trigger study_guard_call before insert on public.calls for each row execute function study_delivery.guard_direct();

create table study_delivery.pending (
 id uuid primary key default gen_random_uuid(), kind text not null, event uuid not null,
 conversation uuid not null, actor uuid not null, devices uuid[] not null, expires timestamptz not null
);
revoke all on study_delivery.pending from public,anon,authenticated;
create index pending_expiry on study_delivery.pending(expires);
create function study_delivery.enqueue() returns trigger language plpgsql security definer set search_path='' as $$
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
    where p.conversation_id=new.conversation_id and d.user_id<>actor and d.updated_at>now()-interval '60 days'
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
create trigger study_notify_message after insert on public.messages for each row execute function study_delivery.enqueue();
create trigger study_notify_call after insert or update of is_active on public.calls for each row execute function study_delivery.enqueue();

-- Only the Worker holds the preimage. Tickets are consumed atomically before delivery.
create function study_delivery.claim(delivery uuid,proof text) returns jsonb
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
 where d.id=any(t.devices) and d.user_id<>t.actor and exists(
 select 1 from public.conversation_participants p where p.conversation_id=t.conversation and p.user_id=d.user_id)
 and not exists(select 1 from public.study_blocks b where (b.user_id=t.actor and b.blocked_id=d.user_id)
 or (b.user_id=d.user_id and b.blocked_id=t.actor));
 return coalesce(result,'[]'::jsonb);
end $$;
revoke all on all functions in schema study_delivery from public,anon,authenticated;
grant usage on schema study_delivery to anon;
grant execute on function study_delivery.claim(uuid,text) to anon;
create function public.claim_android_delivery(delivery uuid,proof text) returns jsonb
 language sql security invoker set search_path='' as $$ select study_delivery.claim(delivery,proof) $$;
revoke all on function public.claim_android_delivery(uuid,text) from public,anon,authenticated;
grant execute on function public.claim_android_delivery(uuid,text) to anon;
notify pgrst,'reload schema';
commit;
