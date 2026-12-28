-- Keep user selections on profiles untouched. Older clients still select * from this path.
begin;
revoke all on table public.interest_categories from public, anon, authenticated;
drop policy "Anyone can view interest categories" on public.interest_categories;
alter table public.interest_categories set schema study_privacy;

-- Snapshot only the approved display labels. Future private rows and columns cannot
-- reach the compatibility view. Preserve existing IDs and timestamps.
do $catalog$
declare labels text; total integer;
begin
  select count(*), string_agg(format('(%L::uuid,%L::text,%L::text,%L::timestamptz)',
    id,name,emoji,created_at), ',' order by name)
  into total, labels
  from study_privacy.interest_categories
  where (name,emoji) in (
    ('Discussions','🗣️'),
    ('Calls','📞'),
    ('Texters','✍️'),
    ('Bookreaders','📖'),
    ('Class Dodgers','🏃‍♂️'),
    ('Morning Readers','☀️'),
    ('Group Studies','👥'),
    ('Research','🔍'),
    ('Note Taking','📝'),
    ('Exam Prep','📑'),
    ('Peer Tutoring','🎓'),
    ('Project Work','🏗️'),
    ('Music','🎵'),
    ('Gaming','🎮'),
    ('Sports','⚽'),
    ('Travel','✈️'),
    ('Food','🍕'),
    ('Tech','💻'),
    ('Art','🎨'),
    ('Anime','🎌')
  );
  if total <> 20 then raise exception 'Interest list changed, review before proceeding'; end if;
  execute format('create view public.interest_categories with (security_invoker=true) as
    select * from (values %s) as labels(id,name,emoji,created_at)
    where (select auth.uid()) is not null', labels);
end;
$catalog$;
revoke all on public.interest_categories from public, anon, authenticated;
grant select on public.interest_categories to authenticated;
notify pgrst, 'reload schema';
commit;
