begin;
set local lock_timeout='4s';
-- A previous client sends is_recording=false as part of ending a call.
-- Change only this predicate in the installed call guard, retaining any
-- independent checks for membership, identity, timing and recording fields.
do $compat$
declare
 definition text:=pg_catalog.pg_get_functiondef('public.guard_call_control()'::regprocedure);
 original constant text:='NEW.is_recording IS DISTINCT FROM OLD.is_recording';
 replacement constant text:='(NEW.is_recording IS DISTINCT FROM OLD.is_recording AND NOT (OLD.is_active IS TRUE AND NEW.is_active IS FALSE AND OLD.is_recording IS TRUE AND NEW.is_recording IS FALSE))';
begin
 if not exists(select from pg_catalog.pg_trigger where tgrelid='public.calls'::regclass
   and tgname='study_host_recording' and tgenabled='O') then
   raise exception 'Install the independent recording guard first';
 end if;
 if position(replacement in definition)>0 then return; end if;
 if position('Only the call host can manage recording' in definition)=0 then
   if position(original in definition)=0 then return; end if;
   raise exception 'Review the current recording guard';
 end if;
 if array_length(string_to_array(definition,original),1)<>2
   or position('NEW.recorded_by IS DISTINCT FROM OLD.recorded_by' in definition)=0 then
   raise exception 'Unexpected call guard revision';
 end if;
 execute replace(definition,original,replacement);
end $compat$;
commit;
