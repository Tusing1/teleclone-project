-- Staged only. Deliberately outside automatic Supabase/Lovable migrations.
-- Independent Apple device registry and delivery tickets. No Android functions replaced.
begin;
set local lock_timeout='4s';
create schema study_apple;
revoke all on schema study_apple from public,anon,authenticated;
create table study_apple.sender (
 singleton boolean primary key default true check(singleton),
 endpoint text not null check(endpoint ~ '^https://[a-z0-9.-]+/deliver$'),
 digest text not null check(digest ~ '^[0-9a-f]{64}$')
);
create table study_apple.devices (
 registration uuid not null unique default gen_random_uuid(),
 installation uuid primary key, account uuid not null references auth.users(id) on delete cascade,
 voip text check(voip is null or (length(voip) between 32 and 512 and voip ~ '^[0-9a-f]+$' and length(voip)%2=0)),
 binding uuid not null unique, token text not null check(length(token) between 32 and 512 and token ~ '^[0-9a-f]+$' and length(token)%2=0),
 environment text not null check(environment in ('sandbox','production')),
 refreshed timestamptz not null default now(), unique(token,environment), unique(voip,environment)
);
create index apple_account on study_apple.devices(account);
create table study_apple.mutes (
 installation uuid not null, account uuid references auth.users(id) on delete cascade,
 room uuid references public.conversations(id) on delete cascade,
 until_ms bigint not null, primary key(installation,account,room)
);
create table study_apple.pending (
 id uuid primary key default gen_random_uuid(), kind text not null, actor uuid not null,
 event uuid not null, chat uuid not null, registrations uuid[] not null, expires timestamptz not null
);
create index apple_expiry on study_apple.pending(expires);
revoke all on all tables in schema study_apple from public,anon,authenticated;
alter table study_apple.sender enable row level security;
alter table study_apple.devices enable row level security;
alter table study_apple.mutes enable row level security;
alter table study_apple.pending enable row level security;

create function study_apple.register_device(installation uuid,expected_owner uuid,account_binding uuid,device_token text,target_env text)
returns void language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid();
begin
 if who is null or who is distinct from expected_owner or installation is null or account_binding is null
 or account_binding=installation or not exists(select 1 from study_apple.sender)
 then raise exception 'Registration unavailable'; end if;
 perform pg_advisory_xact_lock(hashtextextended(who::text,2));
 delete from study_apple.devices d where d.account=who and refreshed<now()-interval '60 days';
 if (select count(*) from study_apple.devices d where d.account=who and d.installation<>$1)>=10 then
   raise exception 'Device limit reached'; end if;
 -- Invalidate pending notices on an account change. Mutes follow only the same owner and installation. The installation ID
 -- is a private per-install capability. A public binding may never move to a different account.
 if exists(select 1 from study_apple.devices d where d.binding=$3 and (d.account<>who or d.installation<>$1))
 then raise exception 'Registration unavailable'; end if;
 delete from study_apple.devices d where d.installation=$1 and d.account<>who;
 insert into study_apple.devices as d(installation,account,binding,token,environment)
 values($1,who,$3,$4,$5) on conflict on constraint devices_pkey do update
 set registration=case when d.binding=excluded.binding and d.environment=excluded.environment then d.registration else gen_random_uuid() end,
     voip=case when d.binding=excluded.binding and d.environment=excluded.environment then d.voip else null end,
     binding=excluded.binding, token=excluded.token, environment=excluded.environment,refreshed=now()
 where d.account=who;
 if not found then raise exception 'Registration unavailable'; end if;
exception when unique_violation then raise exception 'Registration unavailable';
end $$;
-- A VoIP token is separate from ordinary APNs. It can only attach to the
-- authenticated, already opted-in installation and is cleared on a new binding.
create function study_apple.update_voip(installation uuid,expected_owner uuid,account_binding uuid,voip_token text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or auth.uid() is distinct from expected_owner then raise exception 'Access denied'; end if;
 update study_apple.devices d set voip=nullif($4,'')
 where d.installation=$1 and d.account=auth.uid() and d.binding=$3 and d.token is distinct from $4;
 if not found then raise exception 'Registration unavailable'; end if;
exception when unique_violation or check_violation then raise exception 'Registration unavailable';
end $$;

create function study_apple.disable_device(installation uuid) returns void
 language sql security definer set search_path='' as $$
 delete from study_apple.devices d where d.installation=$1 and d.account=auth.uid()
$$;
create function study_apple.mute(installation uuid,expected_owner uuid,rooms uuid[],until_ms bigint) returns void
language plpgsql security definer set search_path='' as $$
declare item uuid;
begin
 if expected_owner is distinct from auth.uid() or cardinality(rooms) not between 1 and 100
 or until_ms not between 0 and 8640000000000000 or not exists(
 select 1 from study_apple.devices d where d.installation=$1 and d.account=auth.uid())
 then raise exception 'Settings unavailable'; end if;
 foreach item in array rooms loop
  if not coalesce(public.security_member(auth.uid(),item),false) then raise exception 'Access denied'; end if;
  delete from study_apple.mutes m where m.installation=$1 and m.account=auth.uid() and m.room=item;
  if until_ms>0 then insert into study_apple.mutes values($1,auth.uid(),item,$4); end if;
 end loop;
end $$;

create function study_apple.eligible(actor uuid,chat uuid,kind text)
returns setof study_apple.devices language sql stable set search_path='' as $$
 select d.* from study_apple.devices d
 where d.account<>actor and d.refreshed>now()-interval '60 days'
 and exists(select 1 from public.conversation_participants p where p.user_id=d.account and p.conversation_id=chat)
 and public.security_member(d.account,chat)
 and not exists(select 1 from public.study_blocks b where (b.user_id=actor and b.blocked_id=d.account)
   or (b.user_id=d.account and b.blocked_id=actor))
 and (kind<>'message' or not exists(select 1 from study_apple.mutes m
   where m.installation=d.installation and m.account=d.account and m.room=chat and m.until_ms>extract(epoch from now())*1000))
$$;

create function study_apple.enqueue() returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid; k text; batch uuid[]; ticket uuid; url text;
begin
 select endpoint into url from study_apple.sender;
 if url is null then return new; end if;
 if tg_table_name='messages' then
   if new.message_type='system' then return new; end if;
   actor:=new.sender_id; k:='message';
 else
   actor:=new.started_by;
   if tg_op='UPDATE' then
     if not old.is_active or new.is_active then return new; end if;
     k:='ended';
   elsif new.is_active then k:='call'; else return new; end if;
 end if;
 if k<>'ended' and (actor is distinct from auth.uid() or not coalesce(public.security_member(actor,new.conversation_id),false))
 then return new; end if;
 delete from study_apple.pending where expires<now();
 for batch in
  select array_agg(x.registration) from (
   select d.registration,row_number() over(order by d.registration) as pos from study_apple.eligible(actor,new.conversation_id,k) d
  ) x group by (x.pos-1)/24
 loop
  insert into study_apple.pending(kind,event,chat,actor,registrations,expires)
   values(k,new.id,new.conversation_id,actor,batch,now()+case when k='message' then interval '1 hour' else interval '45 seconds' end)
   returning id into ticket;
  perform net.http_post(url:=url,body:=jsonb_build_object('delivery',ticket),timeout_milliseconds:=15000);
 end loop;
 return new;
exception when others then
 raise warning 'Apple delivery unavailable (%)',sqlstate;
 return new;
end $$;
create trigger study_apple_message after insert on public.messages for each row execute function study_apple.enqueue();
create trigger study_apple_call after insert or update of is_active on public.calls for each row execute function study_apple.enqueue();

create function study_apple.claim(delivery uuid,proof text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t study_apple.pending; result jsonb; direct_voice boolean:=false;
begin
 if length(proof) is distinct from 64 or not exists(select 1 from study_apple.sender s where
    s.digest=encode(sha256(convert_to(proof,'UTF8')),'hex')) then raise exception 'Access denied'; end if;
 delete from study_apple.pending where id=delivery returning * into t;
 if not found or t.expires<=clock_timestamp() then return '[]'::jsonb; end if;
 if t.kind<>'ended' and not coalesce(public.security_member(t.actor,t.chat),false) then return '[]'::jsonb; end if;
 if t.kind='message' then
   if not exists(select 1 from public.messages where id=t.event and conversation_id=t.chat and sender_id=t.actor)
   then return '[]'::jsonb; end if;
 elsif not exists(select 1 from public.calls where id=t.event and conversation_id=t.chat
   and started_by=t.actor and is_active=(t.kind='call')) then return '[]'::jsonb; end if;
 -- Only fresh one-to-one voice calls qualify for PushKit. No message, class,
 -- cancellation or reminder can wake a system call screen.
 if t.kind='call' then
   select exists(select 1 from public.conversations c join public.calls a on a.conversation_id=c.id
     where c.id=t.chat and c.type='direct' and a.id=t.event and a.call_type='voice'
       and a.is_active and a.started_at between clock_timestamp()-interval '45 seconds' and clock_timestamp()+interval '5 seconds'
       and (select count(*) from public.conversation_participants p where p.conversation_id=c.id)=2)
     into direct_voice;
 end if;
 -- The sender can isolate a sandbox trial by server-issued registration.
 -- This value never appears in the notification payload.
 select jsonb_agg(jsonb_build_object('registration',d.registration,'token',d.token,'binding',d.binding,'environment',d.environment,
   'direct',direct_voice,'voip',case when direct_voice then d.voip end,
   'conversation',t.chat,'event',t.event,'kind',t.kind,'expires',floor(extract(epoch from t.expires))))
 into result from study_apple.eligible(t.actor,t.chat,t.kind) d where d.registration=any(t.registrations);
 return coalesce(result,'[]'::jsonb);
end $$;

create function public.apple_register(installation uuid,expected_owner uuid,account_binding uuid,device_token text,target_env text)
 returns void language sql security invoker set search_path='' as $$select study_apple.register_device($1,$2,$3,$4,$5)$$;
create function public.apple_voip(installation uuid,expected_owner uuid,account_binding uuid,voip_token text)
 returns void language sql security invoker set search_path='' as $$select study_apple.update_voip($1,$2,$3,$4)$$;
create function public.apple_disable(installation uuid) returns void language sql security invoker set search_path=''
 as $$select study_apple.disable_device($1)$$;
create function public.apple_mute(installation uuid,expected_owner uuid,rooms uuid[],until_ms bigint)
 returns void language sql security invoker set search_path='' as $$select study_apple.mute($1,$2,$3,$4)$$;
create function public.apple_claim(delivery uuid,proof text) returns jsonb language sql security invoker set search_path=''
 as $$select study_apple.claim($1,$2)$$;

revoke all on all functions in schema study_apple from public,anon,authenticated;
revoke all on function public.apple_register,public.apple_voip,public.apple_disable,public.apple_mute,public.apple_claim from public,anon,authenticated;
grant usage on schema study_apple to anon,authenticated;
grant execute on function study_apple.register_device,study_apple.update_voip,study_apple.disable_device,study_apple.mute,
 public.apple_register,public.apple_voip,public.apple_disable,public.apple_mute to authenticated;
grant execute on function study_apple.claim,public.apple_claim to anon;
notify pgrst,'reload schema';
commit;
