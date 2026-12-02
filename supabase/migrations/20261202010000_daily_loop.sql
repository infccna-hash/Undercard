-- Undercard: the daily loop
--   * house fighters: in-house sparring partners with fixed styles (never posing as people)
--   * ghost fights: fight a recorded model of a real player while they're away
--   * welcome flag and morning-report bookmark on profiles
--   * scars: permanent marks earned in fights that mattered
--   * weekly chapter fight cards (single-elimination brackets)
--
-- New internal functions are closed to anon/authenticated explicitly (see audit UC-01).

-- ---------------------------------------------------------------------------
-- Profiles: house fighters, welcome, morning report, ghost record
-- ---------------------------------------------------------------------------

-- House fighters have no auth user, so the profile → auth.users FK becomes a trigger:
-- deleting an auth user still deletes their profile.
alter table public.profiles drop constraint profiles_id_fkey;

create or replace function public.delete_profile_for_auth_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.profiles where id = old.id and not is_house;
  return old;
end $$;
revoke execute on function public.delete_profile_for_auth_user() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on function public.delete_profile_for_auth_user() from anon, authenticated;
  end if;
end $$;

create trigger on_auth_user_deleted
  after delete on auth.users
  for each row execute function public.delete_profile_for_auth_user();

alter table public.profiles
  add column is_house       boolean not null default false,
  add column house_style    text,
  add column house_tell     text,
  add column house_order    integer,
  add column welcomed_at    timestamptz,
  add column report_seen_at timestamptz not null default now(),
  add column ghost_wins     integer not null default 0,
  add column ghost_losses   integer not null default 0,
  add constraint house_needs_style check (not is_house or house_style is not null);

create index profiles_house_idx on public.profiles (is_house, house_order);

-- ---------------------------------------------------------------------------
-- Fights: modes, rated flag, weekly card link
-- ---------------------------------------------------------------------------
alter table public.fights
  add column mode    text not null default 'live' check (mode in ('live', 'house', 'ghost', 'card')),
  add column rated   boolean not null default true,
  add column card_id uuid;

alter table public.fights drop constraint fights_end_reason_check;
alter table public.fights add constraint fights_end_reason_check
  check (end_reason in ('knockout', 'decision', 'double_knockout', 'forfeit', 'towel'));

-- One open live fight per pair (either direction), as before.
drop index public.fights_one_open_per_pair;
create unique index fights_one_open_live_per_pair on public.fights (
  least(challenger_id, opponent_id),
  greatest(challenger_id, opponent_id)
) where status in ('pending', 'active') and mode = 'live';

-- One running practice fight per opponent (house or ghost).
create unique index fights_one_open_practice_per_pair on public.fights (challenger_id, opponent_id)
  where status = 'active' and mode in ('house', 'ghost');

create index fights_ghost_owner_idx on public.fights (opponent_id, mode, finished_at desc);

-- ---------------------------------------------------------------------------
-- Scars
-- ---------------------------------------------------------------------------
create table public.scars (
  user_id   uuid not null references public.profiles (id) on delete cascade,
  kind      text not null check (kind in (
              'first_blood', 'knockout_artist', 'comeback', 'giant_slayer',
              'iron_jaw', 'full_distance', 'house_cleaner', 'card_champion')),
  fight_id  uuid references public.fights (id) on delete set null,
  earned_at timestamptz not null default now(),
  primary key (user_id, kind)
);

-- ---------------------------------------------------------------------------
-- Weekly chapter fight cards
-- ---------------------------------------------------------------------------
alter table public.chapters add column is_house boolean not null default false;

create table public.fight_cards (
  id          uuid primary key default gen_random_uuid(),
  chapter_id  uuid not null references public.chapters (id) on delete cascade,
  week_start  date not null,
  size        integer not null check (size in (4, 8)),
  status      text not null default 'running' check (status in ('running', 'finished')),
  champion_id uuid references public.profiles (id),
  created_at  timestamptz not null default now(),
  finished_at timestamptz,
  unique (chapter_id, week_start)
);

create table public.fight_card_matches (
  card_id   uuid not null references public.fight_cards (id) on delete cascade,
  round     integer not null,
  slot      integer not null,
  a_id      uuid references public.profiles (id),
  b_id      uuid references public.profiles (id),
  seed_a    integer,
  seed_b    integer,
  fight_id  uuid references public.fights (id) on delete set null,
  winner_id uuid references public.profiles (id),
  primary key (card_id, round, slot)
);

alter table public.fights
  add constraint fights_card_fk foreign key (card_id) references public.fight_cards (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Ghost record (service role only)
-- ---------------------------------------------------------------------------
create or replace function public.apply_ghost_stats(p_user_id uuid, p_respect_delta integer, p_win integer, p_loss integer)
returns void language sql security definer set search_path = public as $$
  update profiles set
    respect = respect + p_respect_delta,
    ghost_wins = ghost_wins + p_win,
    ghost_losses = ghost_losses + p_loss
  where id = p_user_id and not is_house;
$$;
revoke execute on function public.apply_ghost_stats(uuid, integer, integer, integer) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on function public.apply_ghost_stats(uuid, integer, integer, integer) from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.apply_ghost_stats(uuid, integer, integer, integer) to service_role;
  end if;
end $$;

-- Chapter rankings leave out the house chapter.
create or replace view public.chapter_standings
with (security_invoker = true) as
select
  c.id, c.name, c.slug, c.motto,
  count(m.user_id)::int               as members,
  coalesce(sum(p.respect), 0)::int    as total_respect,
  coalesce(round(avg(p.respect)), 0)::int as avg_respect
from public.chapters c
left join public.chapter_members m on m.chapter_id = c.id
left join public.profiles p on p.id = m.user_id
where not c.is_house
group by c.id;

-- ---------------------------------------------------------------------------
-- RLS: read-only, like everything else
-- ---------------------------------------------------------------------------
alter table public.scars              enable row level security;
alter table public.fight_cards        enable row level security;
alter table public.fight_card_matches enable row level security;
create policy "scars are visible to fighters"       on public.scars              for select to authenticated using (true);
create policy "fight cards are visible to fighters" on public.fight_cards        for select to authenticated using (true);
create policy "card matches are visible to fighters" on public.fight_card_matches for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- The house: eight sparring partners and their gym, The Basement.
-- Respect is fixed; they never appear in the rankings.
-- ---------------------------------------------------------------------------
insert into public.profiles (id, handle, display_name, respect, is_house, house_style, house_tell, house_order) values
  ('00000000-0000-4000-a000-000000000001', 'coin_flip',    'Coin Flip',    900,  true, 'random',     'Throws whatever comes to mind. There is no pattern to read, so just play solid.', 1),
  ('00000000-0000-4000-a000-000000000002', 'the_wall',     'The Wall',     950,  true, 'wall',       'Covers up most rounds. Block loses to grapple and heavy.', 2),
  ('00000000-0000-4000-a000-000000000003', 'haymaker',     'Haymaker',     1000, true, 'haymaker',   'Swings heavy whenever he has the gas. Strike and feint beat heavy. Watch his stamina.', 3),
  ('00000000-0000-4000-a000-000000000004', 'the_liar',     'The Liar',     1050, true, 'liar',       'Loves to fake. Block and grapple beat feint.', 4),
  ('00000000-0000-4000-a000-000000000005', 'clinch_king',  'Clinch King',  1100, true, 'clinch',     'Wants to tie you up. Strike and heavy beat grapple.', 5),
  ('00000000-0000-4000-a000-000000000006', 'mirror_man',   'Mirror Man',   1150, true, 'mirror',     'Copies whatever you threw last round. Throw what beats your own last move.', 6),
  ('00000000-0000-4000-a000-000000000007', 'counterpunch', 'Counterpunch', 1250, true, 'counter',    'Throws what beats your last move. Stay unpredictable, or counter the counter.', 7),
  ('00000000-0000-4000-a000-000000000008', 'old_timer',    'Old Timer',    1400, true, 'adaptive',   'Studies your habits all fight long and punishes them. Mix it up.', 8);

insert into public.chapters (id, name, slug, motto, house_rules, leader_id, is_house) values (
  '00000000-0000-4000-b000-000000000001',
  'The Basement',
  'the-basement',
  'Everyone starts down here.',
  array[
    'What happens in a chapter stays in the chapter.',
    'You fight the person in front of you, not the leaderboard.',
    'Everyone leaves marked. Even the winner.',
    'Nobody buys respect. You earn it one night at a time.'
  ],
  '00000000-0000-4000-a000-000000000008',
  true
);

insert into public.chapter_members (chapter_id, user_id, role)
select '00000000-0000-4000-b000-000000000001', id,
       case when handle = 'old_timer' then 'leader' else 'member' end
from public.profiles where is_house;
