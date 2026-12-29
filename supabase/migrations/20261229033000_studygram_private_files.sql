begin;
-- No updates to stored objects, message paths or existing downloads.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('study-files','study-files',false,52428800,array['application/pdf','text/plain','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png','image/gif','image/webp','audio/mpeg','audio/webm','audio/ogg','audio/wav','audio/mp4','audio/x-m4a','video/mp4','video/webm']);
update storage.buckets set file_size_limit=least(coalesce(file_size_limit,52428800),52428800),
allowed_mime_types=(select allowed_mime_types from storage.buckets where id='study-files') || array['image/avif','image/heic','image/heif','image/bmp']
where id='chat-media' and allowed_mime_types is null;

create index if not exists study_attachment_lookup on public.messages(file_url,conversation_id) where file_url is not null and file_url like 'https://plhzfgfrlxywxaccewyh.supabase.co/storage/v1/object/authenticated/study-files/%';
-- Reuse the conversation predicate, including linked discussion membership.
create function study_privacy.read_attachment(p_name text) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(
    select 1 from public.messages m
    where m.file_url like 'https://plhzfgfrlxywxaccewyh.supabase.co/storage/v1/object/authenticated/study-files/%'
      and m.file_url='https://plhzfgfrlxywxaccewyh.supabase.co/storage/v1/object/authenticated/study-files/'||p_name
      and public.is_conversation_member(auth.uid(),m.conversation_id)
  )
$$;
revoke all on function study_privacy.read_attachment(text) from public,anon;
grant execute on function study_privacy.read_attachment(text) to authenticated;
create policy "Upload own study files" on storage.objects for insert to authenticated
with check(bucket_id='study-files' and owner_id=(select auth.uid()::text)
 and name ~ ('^'||(select auth.uid()::text)||'/[0-9a-f-]{36}\.(pdf|txt|doc|docx|jpe?g|gif|webp|png|mp3|webm|ogg|wav|mp4|m4a)$'));
create policy "Read attachments shared with this account" on storage.objects for select to authenticated
using(bucket_id='study-files' and (owner_id=(select auth.uid()::text) or study_privacy.read_attachment(name)));

-- A pasted reference must not make its author a reader. Check access *before*
-- publishing a file, including forwards and replacement uploads.
create function study_privacy.check_attachment() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 prefix constant text:='https://plhzfgfrlxywxaccewyh.supabase.co/storage/v1/object/authenticated/study-files/';
 path text;
 actor uuid:=auth.uid();
begin
 if new.file_url is null or not starts_with(new.file_url,prefix) then return new; end if;
 if tg_op='UPDATE' and old.file_url is not distinct from new.file_url and old.conversation_id=new.conversation_id then return new;end if;
 path:=substr(new.file_url,length(prefix)+1);
 if actor is null or new.sender_id is distinct from actor or not exists(
   select 1 from storage.objects o where o.bucket_id='study-files' and o.name=path
     and (o.owner_id=actor::text or study_privacy.read_attachment(path))
 ) then raise exception 'Attachment unavailable' using errcode='42501';end if;
 return new;
end$$;
revoke all on function study_privacy.check_attachment() from public,anon,authenticated;
create trigger study_attachment_access before insert or update of conversation_id,file_url on public.messages
for each row execute function study_privacy.check_attachment();
commit;
