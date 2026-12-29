begin;
set local lock_timeout='4s';
-- Preserve old rows for account cleanup. No new writes on profile creation.
drop trigger if exists on_profile_created_init_streak on public.profiles;
revoke all on function public.initialize_user_login_streak() from public,anon,authenticated,service_role;
revoke all on public.login_streaks from public,anon,authenticated,service_role;
create policy "Retired streaks" on public.login_streaks as restrictive for all to anon,authenticated using(false) with check(false);

revoke all on public.ai_usage from public,anon,authenticated;
drop policy if exists "Users can insert their own AI usage" on public.ai_usage;
drop policy if exists "Users can update their own AI usage" on public.ai_usage;
create policy "Server owns usage" on public.ai_usage as restrictive for all to anon,authenticated using(false) with check(false);

-- Add to the existing call checks, which still enforce membership, immutable
-- call identity and permissions to end the call.
create function study_privacy.guard_recording() returns trigger
language plpgsql set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null then return new; end if;
 if tg_op='UPDATE' then
  if new.is_active is false and old.is_active then new.is_recording:=false; end if;
  if row(new.recorded_by,new.recording_title,new.recording_url) is not distinct from
     row(old.recorded_by,old.recording_title,old.recording_url)
  and (new.is_recording is not distinct from old.is_recording or (old.is_active and new.is_active is false))
  then return new; end if;
  if actor is distinct from old.started_by then
   raise exception 'Only the host may change a recording' using errcode='42501';
  end if;
 end if;
 if actor is distinct from new.started_by or (new.recorded_by is not null and actor is distinct from new.recorded_by)
 or (new.is_recording and (new.is_active is not true or actor is distinct from new.recorded_by)) then
  raise exception 'Recording requires an active host' using errcode='42501';
 end if;
 return new;
end$$;
revoke all on function study_privacy.guard_recording() from public,anon,authenticated;
create trigger study_host_recording before insert or update on public.calls
 for each row execute function study_privacy.guard_recording();
commit;
