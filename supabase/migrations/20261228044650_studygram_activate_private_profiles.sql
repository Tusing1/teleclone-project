-- Activate only after the compatible client and directory are available.
begin;
set local lock_timeout='4s';
do $$ begin
 if to_regclass('public.study_directory') is null or not exists(
 select 1 from pg_trigger where tgname='zz_study_signup' and tgrelid='auth.users'::regclass and tgenabled='O')
 then raise exception 'Install the directory and signup handler first'; end if;
end $$;
alter table public.profiles enable row level security;
drop policy "Authenticated users can discover profiles" on public.profiles;
alter policy "Users can view related profiles" on public.profiles to authenticated using(user_id=(select auth.uid()));
alter policy "Users can insert their own profile" on public.profiles to authenticated
 with check(user_id=(select auth.uid()) and referred_by is null);
alter policy "Users can update their own profile" on public.profiles to authenticated
 using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
revoke all on public.profiles from public,anon;
revoke update,insert,delete,truncate,references,trigger on public.profiles from authenticated;
grant select,insert(user_id,username,full_name,avatar_url,bio,last_seen,is_online,interests,phone_number,study_details),
 update(username,full_name,avatar_url,bio,last_seen,is_online,interests,phone_number,study_details)
 on public.profiles to authenticated;
drop policy "System can create referrals" on public.user_referrals;
revoke all on public.user_referrals from public,anon,authenticated;
grant select on public.user_referrals to authenticated;
do $$ begin
 if has_table_privilege('authenticated','public.user_referrals','insert')
 or has_column_privilege('authenticated','public.profiles','referred_by','update')
 or has_table_privilege('anon','public.profiles','select')
 then raise exception 'Unexpected permissions. Changes rolled back'; end if;
end $$;
notify pgrst,'reload schema';
commit;
