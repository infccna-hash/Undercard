-- Undercard: initial schema
--
-- Security model
--   * Clients (anon / authenticated) can only READ, through row level security.
--   * Every write goes through Next.js server actions, which verify the user's
--     session and then write with the service role. Game rules live in one
--     place (src/lib/game/engine.ts) instead of being duplicated in SQL.
--   * Hidden information (a move the opponent hasn't seen yet) is protected by
--     RLS on fight_moves: you can only read your own moves. Revealed moves are
--     copied into fight_rounds once both are in.

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  handle        text not null unique check (handle ~ '^[a-z0-9_]{3,20}$'),
  display_name  text check (char_length(display_name) <= 40),
  respect       integer not null default 1000,
  wins          integer not null default 0,
  losses        integer not null default 0,
  draws         integer not null default 0,
  bruises       integer not null default 0 check (bruises between 0 and 10),
  bruises_at    timestamptz not null default now(),
  created_at    timestamptz not null default now()
);

create index profiles_respect_idx on public.profiles (respect desc);

-- ---------------------------------------------------------------------------
-- Chapters (invite-only clubs). One chapter per fighter.
-- ---------------------------------------------------------------------------
create table public.chapters (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 3 and 40),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  motto       text check (char_length(motto) <= 120),
  house_rules text[] not null default '{}',
  leader_id   uuid not null references public.profiles (id),
  created_at  timestamptz not null default now()
);

create table public.chapter_members (
  chapter_id uuid not null references public.chapters (id) on delete cascade,
  user_id    uuid not null unique references public.profiles (id) on delete cascade,
  role       text not null default 'member' check (role in ('leader', 'member')),
  joined_at  timestamptz not null default now(),
  primary key (chapter_id, user_id)
);

-- Invite codes live apart from chapters so only members can read them.
create table public.chapter_invites (
  chapter_id uuid primary key references public.chapters (id) on delete cascade,
  code       text not null unique,
  rotated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Fights. Side A is always the challenger, side B the opponent.
-- ---------------------------------------------------------------------------
create table public.fights (
  id             uuid primary key default gen_random_uuid(),
  challenger_id  uuid not null references public.profiles (id) on delete cascade,
  opponent_id    uuid not null references public.profiles (id) on delete cascade,
  chapter_id     uuid references public.chapters (id) on delete set null,
  status         text not null default 'pending'
                 check (status in ('pending', 'active', 'finished', 'declined', 'cancelled')),
  current_round  integer not null default 1,
  a_hp integer, a_max_hp integer, a_stamina integer,
  b_hp integer, b_max_hp integer, b_stamina integer,
  winner_id      uuid references public.profiles (id),
  end_reason     text check (end_reason in ('knockout', 'decision', 'double_knockout', 'forfeit')),
  respect_delta_a integer,
  respect_delta_b integer,
  created_at     timestamptz not null default now(),
  accepted_at    timestamptz,
  last_action_at timestamptz not null default now(),
  finished_at    timestamptz,
  check (challenger_id <> opponent_id)
);

create index fights_challenger_idx on public.fights (challenger_id, status);
create index fights_opponent_idx on public.fights (opponent_id, status);
create index fights_chapter_idx on public.fights (chapter_id, created_at desc);

-- At most one open fight between the same two people, in either direction.
create unique index fights_one_open_per_pair on public.fights (
  least(challenger_id, opponent_id),
  greatest(challenger_id, opponent_id)
) where status in ('pending', 'active');

create table public.fight_moves (
  fight_id   uuid not null references public.fights (id) on delete cascade,
  round      integer not null,
  fighter_id uuid not null references public.profiles (id) on delete cascade,
  move       text not null check (move in ('strike', 'heavy', 'block', 'grapple', 'feint')),
  created_at timestamptz not null default now(),
  primary key (fight_id, round, fighter_id)
);

create table public.fight_rounds (
  fight_id    uuid not null references public.fights (id) on delete cascade,
  round       integer not null,
  move_a      text not null,
  move_b      text not null,
  damage_to_a integer not null,
  damage_to_b integer not null,
  exchange    text not null check (exchange in ('a', 'b', 'trade', 'standoff')),
  narration   text not null,
  a_hp integer not null, b_hp integer not null,
  a_stamina integer not null, b_stamina integer not null,
  created_at  timestamptz not null default now(),
  -- The primary key is also the guard against two servers resolving the same round.
  primary key (fight_id, round)
);

-- ---------------------------------------------------------------------------
-- Weekly assignments: small real-world challenges that earn respect.
-- ---------------------------------------------------------------------------
create table public.assignments (
  id             uuid primary key default gen_random_uuid(),
  week_start     date not null unique,
  title          text not null,
  body           text not null,
  respect_reward integer not null default 5 check (respect_reward between 0 and 50)
);

create table public.assignment_completions (
  assignment_id uuid not null references public.assignments (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  note          text check (char_length(note) <= 280),
  completed_at  timestamptz not null default now(),
  primary key (assignment_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Atomic stat changes (service role only).
-- Bruise healing mirrors RULES in engine.ts: 1 bruise heals per 8 hours, cap 10.
-- ---------------------------------------------------------------------------
create or replace function public.apply_fight_stats(
  p_user_id uuid,
  p_respect_delta integer,
  p_win integer,
  p_loss integer,
  p_draw integer,
  p_bruises_gained integer
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_healed integer;
begin
  select floor(extract(epoch from (now() - bruises_at)) / 3600 / 8)::int
    into v_healed
    from profiles where id = p_user_id
    for update;

  update profiles set
    respect  = respect + p_respect_delta,
    wins     = wins + p_win,
    losses   = losses + p_loss,
    draws    = draws + p_draw,
    bruises  = least(10, greatest(0, bruises - coalesce(v_healed, 0)) + p_bruises_gained),
    bruises_at = now()
  where id = p_user_id;
end;
$$;

create or replace function public.add_respect(p_user_id uuid, p_amount integer)
returns void
language sql
security definer
set search_path = public
as $$
  update profiles set respect = respect + p_amount where id = p_user_id;
$$;

revoke all on function public.apply_fight_stats(uuid, integer, integer, integer, integer, integer) from public;
revoke all on function public.add_respect(uuid, integer) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.apply_fight_stats(uuid, integer, integer, integer, integer, integer) to service_role;
    grant execute on function public.add_respect(uuid, integer) to service_role;
  end if;
end $$;

-- Chapter standings, for the leaderboard.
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
group by c.id;

-- ---------------------------------------------------------------------------
-- Row level security: read-only for clients.
-- ---------------------------------------------------------------------------
alter table public.profiles               enable row level security;
alter table public.chapters               enable row level security;
alter table public.chapter_members        enable row level security;
alter table public.chapter_invites        enable row level security;
alter table public.fights                 enable row level security;
alter table public.fight_moves            enable row level security;
alter table public.fight_rounds           enable row level security;
alter table public.assignments            enable row level security;
alter table public.assignment_completions enable row level security;

create policy "profiles are visible to fighters"        on public.profiles        for select to authenticated using (true);
create policy "chapters are visible to fighters"        on public.chapters        for select to authenticated using (true);
create policy "rosters are visible to fighters"         on public.chapter_members for select to authenticated using (true);
create policy "fights are visible to fighters"          on public.fights          for select to authenticated using (true);
create policy "revealed rounds are visible to fighters" on public.fight_rounds    for select to authenticated using (true);
create policy "assignments are visible to fighters"     on public.assignments     for select to authenticated using (true);
create policy "completions are visible to fighters"     on public.assignment_completions for select to authenticated using (true);

-- You only ever see your own locked-in moves. The opponent's stays hidden until the round resolves.
create policy "own moves only" on public.fight_moves
  for select to authenticated using (fighter_id = (select auth.uid()));

-- Only members can read their chapter's invite code.
create policy "members read their invite code" on public.chapter_invites
  for select to authenticated using (
    exists (
      select 1 from public.chapter_members m
      where m.chapter_id = chapter_invites.chapter_id
        and m.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- Realtime: push fight updates so both corners see a round resolve live.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.fights, public.fight_rounds;
  end if;
end $$;
