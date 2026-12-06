-- Undercard: Unfinished Business.
--
-- When a real fight ends by forfeit, its board is frozen on the turn it
-- stopped. For a week anyone can step into the walker's corner and play it
-- out against the winner's ghost, as a practice fight. The original result,
-- records and respect never change.
--
-- business_runs links each of those practice fights to the walkout it came
-- from, with how far behind the corner was when the run started (for the
-- Closer scar: a win from 15+ health down). Rows are written by the server
-- (service role) only; signed-in players can read them, as with fights.

create table public.business_runs (
  practice_fight_id uuid primary key references public.fights (id) on delete cascade,
  origin_fight_id   uuid not null references public.fights (id) on delete cascade,
  fighter_id        uuid not null references public.profiles (id) on delete cascade,
  start_deficit     integer not null,
  won               boolean,
  created_at        timestamptz not null default now(),
  finished_at       timestamptz
);
create index business_runs_origin_idx on public.business_runs (origin_fight_id, finished_at);
create index business_runs_fighter_idx on public.business_runs (fighter_id, created_at desc);

alter table public.business_runs enable row level security;
create policy "business runs are visible to fighters" on public.business_runs for select to authenticated using (true);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.business_runs from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke insert, update, delete on public.business_runs from authenticated;
  end if;
end $$;

-- The Closer: a scar, and a line in the Chronicle.
alter table public.scars drop constraint scars_kind_check;
alter table public.scars add constraint scars_kind_check check (kind in (
  'first_blood', 'knockout_artist', 'comeback', 'giant_slayer', 'iron_jaw', 'full_distance',
  'house_cleaner', 'card_champion', 'sponsor', 'vouched_for', 'grudge_settled', 'war_hero', 'closer'));

alter table public.chronicle drop constraint chronicle_kind_check;
alter table public.chronicle add constraint chronicle_kind_check check (kind in (
  'comeback', 'giant_slayer', 'named_finish', 'first_name', 'house_cleaner', 'card_champion',
  'keeper', 'hall', 'legend', 'season', 'grudge', 'war', 'mentor', 'closer'));

-- Proof, not intent.
do $$
begin
  if to_regclass('public.business_runs') is null then
    raise exception 'business_runs is missing';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated')
     and has_table_privilege('authenticated', 'public.business_runs', 'insert') then
    raise exception 'signed-in players can still write business_runs';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon')
     and has_table_privilege('anon', 'public.business_runs', 'select') then
    raise exception 'anon can still read business_runs';
  end if;
  if pg_get_constraintdef((select oid from pg_constraint where conname = 'scars_kind_check')) not like '%closer%' then
    raise exception 'scars_kind_check does not allow closer';
  end if;
  if pg_get_constraintdef((select oid from pg_constraint where conname = 'chronicle_kind_check')) not like '%closer%' then
    raise exception 'chronicle_kind_check does not allow closer';
  end if;
end $$;
