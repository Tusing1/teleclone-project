-- Secondary devices publish a public key only. Keep the primary intact for older clients.
begin;
set local lock_timeout='4s';
create table study_privacy.chat_devices (
  owner_id uuid references auth.users(id) on delete cascade,
  primary_key text not null, device_key text not null,
  touched_at timestamptz not null default now(),
  primary key(owner_id,device_key)
);
alter table study_privacy.chat_devices enable row level security;
revoke all on study_privacy.chat_devices from public, anon, authenticated;
grant select on study_privacy.chat_devices to authenticated;
create policy "Read devices through permitted chat keys" on study_privacy.chat_devices
for select to authenticated using (
  exists(select from public.user_encryption_keys k where k.user_id=owner_id and k.public_key=primary_key)
);
create function study_privacy.chat_device(p_device text,p_primary text,p_remove boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); pub jsonb; canonical text;
begin
 if actor is null or p_device is null or length(p_device)>512 or p_primary is null or length(p_primary)>512
   or p_remove is null then raise exception 'Invalid device' using errcode='42501'; end if;
 pub := p_device::jsonb;
 if jsonb_typeof(pub) is distinct from 'object' or pub ? 'd'
   or pub->>'kty' is distinct from 'EC' or pub->>'crv' is distinct from 'P-256'
   or coalesce(pub->>'x','') !~ '^[A-Za-z0-9_-]{43}$' or coalesce(pub->>'y','') !~ '^[A-Za-z0-9_-]{43}$'
 then raise exception 'Invalid public key' using errcode='22023';end if;
 canonical := jsonb_build_object('kty','EC','crv','P-256','x',pub->>'x','y',pub->>'y','ext',true,'key_ops','[]'::jsonb)::text;
 perform pg_advisory_xact_lock(hashtextextended('chat-devices/'||actor::text,0));
 if p_remove then
    delete from study_privacy.chat_devices where owner_id=actor and device_key=canonical;
    return true;
 end if;
 -- The primary is compared exactly under lock, never updated here.
 perform 1 from public.user_encryption_keys where user_id=actor and public_key=p_primary for share;
 if not found then raise exception 'Account key changed' using errcode='42501';end if;
 insert into study_privacy.chat_devices(owner_id,primary_key,device_key,touched_at)
 values(actor,p_primary,canonical,clock_timestamp())
 on conflict(owner_id,device_key) do update set touched_at=excluded.touched_at,primary_key=excluded.primary_key;
 -- Limit the work for a single message. No message, primary key or private key is removed.
 delete from study_privacy.chat_devices d where d.owner_id=actor and d.device_key in (
   select k.device_key from study_privacy.chat_devices k where k.owner_id=actor
   order by k.touched_at desc,k.device_key offset 7
 );
 return true;
end $$;
create function public.study_chat_device(p_device text,p_primary text,p_remove boolean default false)
returns boolean language sql security invoker set search_path='' as $$
 select study_privacy.chat_device(p_device,p_primary,p_remove)
$$;
create function public.study_chat_keys(p_peer uuid)
returns table(user_id uuid,public_key text,devices text[])
language sql stable security invoker set search_path='' as $$
 select k.user_id,k.public_key,array(
   select d.device_key from study_privacy.chat_devices d
   where d.owner_id=k.user_id and d.primary_key=k.public_key
   order by d.touched_at desc limit 7
 )
 from public.user_encryption_keys k
 where (select auth.uid()) is not null and k.user_id in ((select auth.uid()),p_peer)
 and (k.user_id=(select auth.uid()) or exists(
    select from public.conversations c join public.conversation_participants cp on c.id=cp.conversation_id
    where c.type='direct' and cp.user_id=k.user_id and public.is_conversation_member((select auth.uid()),c.id
    ) and not exists(select from public.study_blocks b where b.user_id=(select auth.uid()) and b.blocked_id=k.user_id)
 ))
$$;
revoke all on function study_privacy.chat_device(text,text,boolean),public.study_chat_device(text,text,boolean),
 public.study_chat_keys(uuid) from public,anon,authenticated;
grant execute on function study_privacy.chat_device(text,text,boolean),public.study_chat_device(text,text,boolean),
 public.study_chat_keys(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
