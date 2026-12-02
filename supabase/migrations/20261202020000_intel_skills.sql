-- Undercard: intel, rumours, skills and trades
--
--   fighter_skills    skills a fighter owns; a teacher's copy cools down for 24h after teaching
--   equipped_skills   up to two on profiles; snapshotted into a_skills / b_skills when a fight starts
--   intel_shares      a verified scouting file passed from one fighter to another (system-built, can't be forged)
--   rumours           a claim a fighter makes about another; may be a bluff; graded after 72 hours
--   offers            gifts and trades of intel and skills

-- ---------------------------------------------------------------------------
-- Skills
-- ---------------------------------------------------------------------------
create table public.fighter_skills (
  user_id        uuid not null references public.profiles (id) on delete cascade,
  skill          text not null check (skill in ('iron_guard', 'heavy_hands', 'clinch_master', 'slippery',
                                                'quick_jab', 'ring_general', 'thick_skin', 'finisher')),
  source         text not null check (source in ('house', 'taught')),
  taught_by      uuid references public.profiles (id) on delete set null,
  acquired_at    timestamptz not null default now(),
  cooldown_until timestamptz,
  primary key (user_id, skill)
);

alter table public.profiles
  add column equipped_skills text[] not null default '{}' check (cardinality(equipped_skills) <= 2);

alter table public.fights
  add column a_skills text[] not null default '{}',
  add column b_skills text[] not null default '{}';

-- House fighters fight with the skill they teach.
update public.profiles set equipped_skills = array['quick_jab']     where handle = 'coin_flip';
update public.profiles set equipped_skills = array['iron_guard']    where handle = 'the_wall';
update public.profiles set equipped_skills = array['heavy_hands']   where handle = 'haymaker';
update public.profiles set equipped_skills = array['slippery']      where handle = 'the_liar';
update public.profiles set equipped_skills = array['clinch_master'] where handle = 'clinch_king';
update public.profiles set equipped_skills = array['thick_skin']    where handle = 'mirror_man';
update public.profiles set equipped_skills = array['finisher']      where handle = 'counterpunch';
update public.profiles set equipped_skills = array['ring_general']    where handle = 'old_timer';

-- ---------------------------------------------------------------------------
-- Intel shares: a snapshot of what the giver saw, built by the server
-- ---------------------------------------------------------------------------
create table public.intel_shares (
  id             uuid primary key default gen_random_uuid(),
  from_id        uuid not null references public.profiles (id) on delete cascade,
  to_id          uuid not null references public.profiles (id) on delete cascade,
  target_id      uuid not null references public.profiles (id) on delete cascade,
  model          jsonb not null,
  samples        integer not null,
  fights         integer not null,
  observed_until timestamptz not null,
  created_at     timestamptz not null default now(),
  check (from_id <> to_id and to_id <> target_id and from_id <> target_id)
);
create index intel_shares_to_idx on public.intel_shares (to_id, target_id, created_at desc);
create index intel_shares_target_idx on public.intel_shares (target_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Rumours: structured claims, never free text
-- ---------------------------------------------------------------------------
create table public.rumours (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null references public.profiles (id) on delete cascade,
  subject_id uuid not null references public.profiles (id) on delete cascade,
  claim      text not null check (claim in ('opens_with', 'answers_with', 'loves', 'folds_to')),
  move       text not null check (move in ('strike', 'heavy', 'block', 'grapple', 'feint')),
  after_move text check (after_move in ('strike', 'heavy', 'block', 'grapple', 'feint')),
  to_id      uuid references public.profiles (id) on delete cascade,
  chapter_id uuid references public.chapters (id) on delete cascade,
  verdict    text check (verdict in ('true', 'bluff', 'unknown')),
  graded_at  timestamptz,
  created_at timestamptz not null default now(),
  check (author_id <> subject_id),
  check ((to_id is not null) <> (chapter_id is not null)),
  check ((claim = 'answers_with') = (after_move is not null))
);
create index rumours_to_idx on public.rumours (to_id, created_at desc);
create index rumours_chapter_idx on public.rumours (chapter_id, created_at desc);
create index rumours_subject_idx on public.rumours (subject_id, created_at desc);
create index rumours_author_idx on public.rumours (author_id, verdict);

-- ---------------------------------------------------------------------------
-- Offers: gifts (want_kind is null, settled at once) and trades (wait for accept)
-- ---------------------------------------------------------------------------
create table public.offers (
  id          uuid primary key default gen_random_uuid(),
  from_id     uuid not null references public.profiles (id) on delete cascade,
  to_id       uuid not null references public.profiles (id) on delete cascade,
  give_kind   text not null check (give_kind in ('intel', 'skill')),
  give_target uuid references public.profiles (id) on delete cascade,
  give_skill  text,
  want_kind   text check (want_kind in ('intel', 'skill')),
  want_target uuid references public.profiles (id) on delete cascade,
  want_skill  text,
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled', 'failed')),
  note        text,
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  check (from_id <> to_id),
  check ((give_kind = 'intel') = (give_target is not null)),
  check ((give_kind = 'skill') = (give_skill is not null)),
  check ((want_kind = 'intel') = (want_target is not null)),
  check ((want_kind = 'skill') = (want_skill is not null))
);
create index offers_to_idx on public.offers (to_id, status, created_at desc);
create index offers_from_idx on public.offers (from_id, status, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS. Skills are public (they show on profiles and in fights). Intel, offers
-- and rumours are visible only to the people involved. The subject of a share
-- or a rumour never sees who passed it on; the server tells them a count.
-- ---------------------------------------------------------------------------
alter table public.fighter_skills enable row level security;
alter table public.intel_shares   enable row level security;
alter table public.rumours        enable row level security;
alter table public.offers         enable row level security;

create policy "skills are visible to fighters" on public.fighter_skills
  for select to authenticated using (true);

create policy "intel visible to giver and receiver" on public.intel_shares
  for select to authenticated using (from_id = (select auth.uid()) or to_id = (select auth.uid()));

create policy "rumours visible to author and audience" on public.rumours
  for select to authenticated using (
    author_id = (select auth.uid())
    or to_id = (select auth.uid())
    or exists (
      select 1 from public.chapter_members m
      where m.chapter_id = rumours.chapter_id and m.user_id = (select auth.uid())
    )
  );

create policy "offers visible to both sides" on public.offers
  for select to authenticated using (from_id = (select auth.uid()) or to_id = (select auth.uid()));
