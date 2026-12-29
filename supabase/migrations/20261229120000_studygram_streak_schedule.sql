begin;
set local lock_timeout='4s';
-- Signup initializes the row with the existing SECURITY DEFINER trigger.
-- Read access remains scoped to the account. Only trusted jobs can write totals.
revoke insert,update,delete,truncate on public.login_streaks from public,anon,authenticated;
drop policy if exists "Users can insert their own login streaks" on public.login_streaks;
drop policy if exists "Users can update their own login streaks" on public.login_streaks;
create policy "Only trusted jobs insert streaks" on public.login_streaks as restrictive for insert to authenticated with check(false);
create policy "Only trusted jobs update streaks" on public.login_streaks as restrictive for update to authenticated using(false) with check(false);
create policy "Only trusted jobs delete streaks" on public.login_streaks as restrictive for delete to authenticated using(false);

-- Android expects UPDATE ... RETURNING id. A STABLE function sees the active
-- row in that statement's starting snapshot. The following statement sees
-- the cancelled row, which no longer qualifies. No schedule details returned.
create function study_privacy.schedule_was_active(item uuid, room uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.conversation_actor_role(room) in ('owner','admin')
 and exists(select from public.scheduled_calls sc where sc.id=item
 and sc.conversation_id=room and sc.is_cancelled is false)
$$;
revoke all on function study_privacy.schedule_was_active(uuid,uuid) from public,anon;
grant execute on function study_privacy.schedule_was_active(uuid,uuid) to authenticated;
alter policy "Members can view scheduled calls" on public.scheduled_calls to authenticated
 using(public.is_conversation_member((select auth.uid()),conversation_id)
 and (is_cancelled is false or study_privacy.schedule_was_active(id,conversation_id)));
alter policy "Admins can create scheduled calls" on public.scheduled_calls
 with check(created_by=auth.uid() and is_cancelled is false and public.conversation_actor_role(conversation_id) in ('owner','admin'));
alter policy "Admins can update scheduled calls" on public.scheduled_calls
 using(is_cancelled is false and public.conversation_actor_role(conversation_id) in ('owner','admin'))
 with check(public.conversation_actor_role(conversation_id) in ('owner','admin'));
commit;
