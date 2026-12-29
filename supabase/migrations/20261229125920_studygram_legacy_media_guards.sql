-- Exact public URLs remain valid by design. Do not claim this makes old files private.
-- Public Storage GET bypasses RLS. These policies restrict API listing and mutation.
begin;
set local lock_timeout='4s';
create policy "No client inventory of legacy media" on storage.objects as restrictive
for select to anon,authenticated using (bucket_id <> 'chat-media');
create policy "Legacy media cannot be overwritten" on storage.objects as restrictive
for update to anon,authenticated using (bucket_id <> 'chat-media') with check (bucket_id <> 'chat-media');
create policy "Legacy media cannot be removed by clients" on storage.objects as restrictive
for delete to anon,authenticated using (bucket_id <> 'chat-media');

-- Existing message references remain the identifiers for saved files, notes and positions.
-- No public listing or object metadata is returned to the reader.
create function public.study_legacy_file_visible(original text) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and length(original) between 1 and 2048
 and starts_with(original,'https://plhzfgfrlxywxaccewyh.supabase.co/storage/v1/object/public/chat-media/')
 and exists (
  select 1 from public.messages m
  where m.file_url=original and public.security_member(auth.uid(),m.conversation_id)
   and not exists(select 1 from study_privacy.inbox_state s
    where s.owner_id=auth.uid() and s.chat_id=m.conversation_id and s.cleared_at is not null
    and (m.created_at is null or m.created_at<=s.cleared_at))
 )
$$;
revoke all on function public.study_legacy_file_visible(text) from public,anon;
grant execute on function public.study_legacy_file_visible(text) to authenticated;

-- A new forward can only come from an accessible older post. The uploader
-- can still attach a new upload from a legacy client for the first time.
create function study_privacy.check_legacy_attachment() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 prefix constant text:='https://plhzfgfrlxywxaccewyh.supabase.co/storage/v1/object/public/chat-media/';
 actor uuid:=auth.uid();
begin
 if new.file_url is null or not starts_with(new.file_url,prefix) then return new; end if;
 if tg_op='UPDATE' and new.file_url is not distinct from old.file_url and new.conversation_id=old.conversation_id then return new; end if;
 if actor is null or actor is distinct from new.sender_id or not (
  public.study_legacy_file_visible(new.file_url) or
  (not exists(select 1 from public.messages m where m.file_url=new.file_url)
   and exists(select 1 from storage.objects o where o.bucket_id='chat-media'
    and o.name=substr(new.file_url,length(prefix)+1) and o.owner_id=actor::text
    and starts_with(o.name,actor::text||'/') and not starts_with(o.name,actor::text||'/avatars/')
    and o.created_at>now()-interval '1 hour'))
 ) then raise exception 'Attachment unavailable' using errcode='42501'; end if;
 return new;
end$$;
revoke all on function study_privacy.check_legacy_attachment() from public,anon,authenticated;
create trigger study_legacy_attachment_access before insert or update of file_url,conversation_id
on public.messages for each row execute function study_privacy.check_legacy_attachment();
notify pgrst,'reload schema';
commit;
