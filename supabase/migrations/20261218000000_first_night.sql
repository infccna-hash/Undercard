-- Undercard: the First Night.
--
-- New fighters see the club's rooms open one at a time, each with a short
-- ceremony, and a checklist of their first steps on the dashboard. What they
-- have done is read from existing tables; this column only keeps what they
-- have SEEN or CHOSEN: ceremonies shown ('room:intel'), 'door:alone',
-- 'done' (checklist dismissed), and 'veteran'.
--
-- Everyone who already has a profile is a veteran: every room stays open for
-- them and no ceremony or checklist appears. New profiles start empty.
-- Writes go through the service role (server action), like every profile
-- write; players can read their own row as today.

alter table public.profiles
  add column if not exists first_night text[] not null default '{}';

update public.profiles set first_night = array['veteran'] where not ('veteran' = any(first_night));

-- Proof, not intent.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'first_night'
  ) then
    raise exception 'profiles.first_night is missing';
  end if;
  if exists (select 1 from public.profiles where not ('veteran' = any(first_night))) then
    raise exception 'an existing profile was not marked veteran';
  end if;
end $$;
