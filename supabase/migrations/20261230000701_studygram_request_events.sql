-- No rows or grants change. Refuse to publish if request visibility changes.
do $events$
begin
  if not exists (select 1 from pg_class where oid='public.friend_requests'::regclass and relrowsecurity)
    or not has_table_privilege('authenticated','public.friend_requests','SELECT')
    or (select count(*) from pg_policies where schemaname='public' and tablename='friend_requests' and cmd in ('SELECT','ALL')) <> 2
    or (select count(distinct qual) from pg_policies where schemaname='public' and tablename='friend_requests'
        and cmd='SELECT' and qual in ('(auth.uid() = receiver_id)','(auth.uid() = sender_id)')) <> 2
  then raise exception 'Check request access before enabling events';
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime'
      and schemaname='public' and tablename='friend_requests') then
    alter publication supabase_realtime add table public.friend_requests;
  end if;
end
$events$;
