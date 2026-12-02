-- Undercard: the cult layer
--   * vows: one line each fighter writes once, in their own words
--   * the Unwritten: secret pages unlocked by what you do in the ring
--   * the Chronicle: the club's history, written by the game as it happens
--   * legends: fighters who've earned it; their ghosts stay in the Hall for good
--   * the Hour and the Keeper: a hidden house fighter who only comes down one night a month

-- ---------------------------------------------------------------------------
-- Profiles: vow, legend status, hidden house fighters
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column vow         text check (vow is null or char_length(vow) between 3 and 90),
  add column vow_at      timestamptz,
  add column legend_at   timestamptz,
  add column house_hidden boolean not null default false;

-- ---------------------------------------------------------------------------
-- The Unwritten: which pages each fighter has found. Private to the fighter.
-- ---------------------------------------------------------------------------
create table public.lore_unlocks (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  page        text not null check (page in (
                'first_night', 'the_count', 'old_wounds', 'a_name', 'every_name', 'the_answer',
                'the_basement', 'the_vow', 'the_ghost', 'the_clock', 'the_hour', 'the_keeper',
                'the_hall', 'the_last_page')),
  fight_id    uuid references public.fights (id) on delete set null,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, page)
);
create index lore_unlocks_fight_idx on public.lore_unlocks (fight_id);

alter table public.lore_unlocks enable row level security;
create policy "fighters see their own pages" on public.lore_unlocks
  for select to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- The Chronicle. `key` makes every entry idempotent: the same event written
-- twice (a retried request, a race) is one row.
-- ---------------------------------------------------------------------------
create table public.chronicle (
  id         uuid primary key default gen_random_uuid(),
  key        text not null unique,
  kind       text not null check (kind in (
               'comeback', 'giant_slayer', 'named_finish', 'first_name', 'house_cleaner',
               'card_champion', 'keeper', 'hall', 'legend')),
  subject_id uuid not null references public.profiles (id) on delete cascade,
  other_id   uuid references public.profiles (id) on delete set null,
  chapter_id uuid references public.chapters (id) on delete set null,
  fight_id   uuid references public.fights (id) on delete set null,
  line       text not null,
  created_at timestamptz not null default now()
);
create index chronicle_recent_idx on public.chronicle (created_at desc);
create index chronicle_chapter_idx on public.chronicle (chapter_id, created_at desc);

alter table public.chronicle enable row level security;
create policy "the chronicle is open to fighters" on public.chronicle
  for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- The Keeper: a house fighter who only appears during the Hour.
-- Reads the shape of your combos, beat by beat. Never listed in the Basement.
-- ---------------------------------------------------------------------------
insert into public.profiles
  (id, handle, display_name, respect, is_house, house_style, house_tell, house_order, house_hidden, equipped_skills)
values (
  '00000000-0000-4000-a000-000000000009', 'the_keeper', 'The Keeper', 1500, true, 'keeper',
  'Keeps the book. Remembers what you throw first, second and third, and answers each one. Change the shape of your combos.',
  99, true, array['ring_general', 'iron_guard']
)
on conflict (id) do nothing;

insert into public.chapter_members (chapter_id, user_id, role)
values ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000009', 'member')
on conflict do nothing;
