-- Undercard: settlement fixes and the "come back tomorrow" layer
--
--   UC-01  internal stat functions locked to the service role
--   UC-02/03/04  settle_turn(): a turn's beats, the fight's new state, both
--          fighters' stats and an outbox event commit together or not at all
--   events         the outbox: every side effect (scars, notifications, wars...) is
--                  driven from here, retried until processed
--   notifications  each fighter's inbox (+ web push subscriptions)
--   presence, quick fights, turn timers, weekly rules
--   taunts, grudge matches, chapter wars, predictions, mentors, seasons

-- ---------------------------------------------------------------------------
-- UC-01: Supabase grants EXECUTE to anon/authenticated by default; revoking
-- from PUBLIC alone leaves those grants in place.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke execute on function public.apply_fight_stats(uuid, integer, integer, integer, integer, integer) from anon, authenticated;
    revoke execute on function public.add_respect(uuid, integer) from anon, authenticated;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Fights: timers, quick fights, the week's rule, grudges
-- ---------------------------------------------------------------------------
alter table public.fights
  add column quick        boolean not null default false,
  add column turn_seconds integer not null default 86400 check (turn_seconds between 30 and 172800),
  add column rule_key     text,
  add column grudge_id    uuid;

alter table public.profiles
  add column last_seen_at timestamptz;
create index profiles_seen_idx on public.profiles (last_seen_at desc) where not is_house;

-- ---------------------------------------------------------------------------
-- The outbox
-- ---------------------------------------------------------------------------
create table public.events (
  id           bigserial primary key,
  kind         text not null,
  fight_id     uuid references public.fights (id) on delete cascade,
  payload      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  claimed_at   timestamptz,
  processed_at timestamptz,
  attempts     integer not null default 0,
  last_error   text
);
create index events_pending_idx on public.events (id) where processed_at is null;
alter table public.events enable row level security; -- server only: no policies

-- ---------------------------------------------------------------------------
-- settle_turn: the only way a fight's state moves forward.
--
--   p = {
--     fight_id, expected_round,
--     rounds: [...beats to log] (empty for a forfeit or towel),
--     state:  { a_hp, b_hp, a_stamina, b_stamina, a_counter, b_counter } (optional),
--     next_round: int (omit when finishing),
--     finish: { winner_id, end_reason, respect_delta_a, respect_delta_b,
--               stats: [{ kind: 'fight'|'ghost', user_id, respect, win, loss, draw, bruises }] }
--   }
--
-- Returns false if someone else already moved the fight on (duplicate beats,
-- stale round, already finished). Any other error rolls everything back.
-- ---------------------------------------------------------------------------
create or replace function public.settle_turn(p jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fight  uuid := (p->>'fight_id')::uuid;
  v_round  integer := (p->>'expected_round')::integer;
  v_state  jsonb := coalesce(p->'state', '{}'::jsonb);
  v_finish jsonb := p->'finish';
  s jsonb;
begin
  if jsonb_typeof(p->'rounds') = 'array' and jsonb_array_length(p->'rounds') > 0 then
    insert into fight_rounds (fight_id, round, turn, beat, move_a, move_b, damage_to_a, damage_to_b,
                              bonus_a, bonus_b, tags, exchange, narration, a_hp, b_hp, a_stamina, b_stamina)
    select v_fight, r.round, r.turn, r.beat, r.move_a, r.move_b, r.damage_to_a, r.damage_to_b,
           coalesce(r.bonus_a, 0), coalesce(r.bonus_b, 0), coalesce(r.tags, '[]'::jsonb), r.exchange, r.narration,
           r.a_hp, r.b_hp, r.a_stamina, r.b_stamina
    from jsonb_to_recordset(p->'rounds') as r(
      round integer, turn integer, beat integer, move_a text, move_b text, damage_to_a integer, damage_to_b integer,
      bonus_a integer, bonus_b integer, tags jsonb, exchange text, narration text,
      a_hp integer, b_hp integer, a_stamina integer, b_stamina integer);
  end if;

  update fights set
    a_hp       = coalesce((v_state->>'a_hp')::integer, a_hp),
    b_hp       = coalesce((v_state->>'b_hp')::integer, b_hp),
    a_stamina  = coalesce((v_state->>'a_stamina')::integer, a_stamina),
    b_stamina  = coalesce((v_state->>'b_stamina')::integer, b_stamina),
    a_counter  = coalesce((v_state->>'a_counter')::boolean, a_counter),
    b_counter  = coalesce((v_state->>'b_counter')::boolean, b_counter),
    current_round = coalesce((p->>'next_round')::integer, current_round),
    last_action_at = now(),
    status          = case when v_finish is null then status else 'finished' end,
    winner_id       = case when v_finish is null then winner_id else (v_finish->>'winner_id')::uuid end,
    end_reason      = case when v_finish is null then end_reason else v_finish->>'end_reason' end,
    respect_delta_a = case when v_finish is null then respect_delta_a else (v_finish->>'respect_delta_a')::integer end,
    respect_delta_b = case when v_finish is null then respect_delta_b else (v_finish->>'respect_delta_b')::integer end,
    finished_at     = case when v_finish is null then finished_at else now() end
  where id = v_fight and status = 'active' and current_round = v_round;
  if not found then
    raise exception 'fight moved on' using errcode = 'UC409';
  end if;

  if v_finish is not null then
    for s in select * from jsonb_array_elements(coalesce(v_finish->'stats', '[]'::jsonb)) loop
      if s->>'kind' = 'fight' then
        perform apply_fight_stats((s->>'user_id')::uuid, (s->>'respect')::integer, (s->>'win')::integer,
                                  (s->>'loss')::integer, (s->>'draw')::integer, (s->>'bruises')::integer);
      elsif s->>'kind' = 'ghost' then
        perform apply_ghost_stats((s->>'user_id')::uuid, (s->>'respect')::integer, (s->>'win')::integer, (s->>'loss')::integer);
      end if;
    end loop;
    insert into events (kind, fight_id, payload) values ('fight_finished', v_fight, v_finish - 'stats');
  elsif jsonb_typeof(p->'rounds') = 'array' and jsonb_array_length(p->'rounds') > 0 then
    insert into events (kind, fight_id, payload) values ('turn_resolved', v_fight, jsonb_build_object('turn', v_round));
  end if;
  return true;
exception
  when unique_violation then return false;
  when sqlstate 'UC409' then return false;
end;
$$;

revoke execute on function public.settle_turn(jsonb) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke execute on function public.settle_turn(jsonb) from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.settle_turn(jsonb) to service_role;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Inbox and push
-- ---------------------------------------------------------------------------
create table public.notifications (
  id         bigserial primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text,
  link       text,
  dedupe     text not null unique,
  created_at timestamptz not null default now(),
  read_at    timestamptz,
  pushed_at  timestamptz
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
create policy "fighters read their own inbox" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));

create table public.push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security; -- server only

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Taunts: the winner of a real fight may leave one line for the loser.
-- ---------------------------------------------------------------------------
create table public.fight_taunts (
  fight_id   uuid primary key references public.fights (id) on delete cascade,
  from_id    uuid not null references public.profiles (id) on delete cascade,
  to_id      uuid not null references public.profiles (id) on delete cascade,
  line       text not null,
  created_at timestamptz not null default now()
);
alter table public.fight_taunts enable row level security;
create policy "taunts are visible to fighters" on public.fight_taunts for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- Grudge matches: best of three, offered after three real fights between two people.
-- ---------------------------------------------------------------------------
create table public.grudges (
  id          uuid primary key default gen_random_uuid(),
  a_id        uuid not null references public.profiles (id) on delete cascade,
  b_id        uuid not null references public.profiles (id) on delete cascade,
  status      text not null default 'offered' check (status in ('offered', 'running', 'finished', 'declined')),
  a_wins      integer not null default 0,
  b_wins      integer not null default 0,
  games       integer not null default 0,
  winner_id   uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  finished_at timestamptz,
  check (a_id <> b_id)
);
create unique index grudges_one_open_per_pair on public.grudges (least(a_id, b_id), greatest(a_id, b_id))
  where status in ('offered', 'running');
alter table public.grudges enable row level security;
create policy "grudges are visible to fighters" on public.grudges for select to authenticated using (true);
alter table public.fights add constraint fights_grudge_fk foreign key (grudge_id) references public.grudges (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Chapter wars: 48 hours, every real fight between the two chapters scores a point.
-- ---------------------------------------------------------------------------
create table public.chapter_wars (
  id             uuid primary key default gen_random_uuid(),
  chapter_a      uuid not null references public.chapters (id) on delete cascade,
  chapter_b      uuid not null references public.chapters (id) on delete cascade,
  declared_by    uuid references public.profiles (id) on delete set null,
  status         text not null default 'declared' check (status in ('declared', 'running', 'finished', 'declined')),
  starts_at      timestamptz,
  ends_at        timestamptz,
  score_a        integer not null default 0,
  score_b        integer not null default 0,
  winner_chapter uuid references public.chapters (id) on delete set null,
  created_at     timestamptz not null default now(),
  check (chapter_a <> chapter_b)
);
create unique index wars_one_open_per_chapter_a on public.chapter_wars (chapter_a) where status in ('declared', 'running');
create unique index wars_one_open_per_chapter_b on public.chapter_wars (chapter_b) where status in ('declared', 'running');
alter table public.chapter_wars enable row level security;
create policy "wars are visible to fighters" on public.chapter_wars for select to authenticated using (true);

-- One row per scoring fight: the primary key means a fight can never score twice.
create table public.war_points (
  war_id     uuid not null references public.chapter_wars (id) on delete cascade,
  fight_id   uuid primary key references public.fights (id) on delete cascade,
  chapter_id uuid not null references public.chapters (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.war_points enable row level security;
create policy "war points are visible to fighters" on public.war_points for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- Watch and predict: spectators call who takes each turn.
-- ---------------------------------------------------------------------------
create table public.predictions (
  fight_id   uuid not null references public.fights (id) on delete cascade,
  turn       integer not null,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  pick       text not null check (pick in ('a', 'b')),
  correct    boolean,
  created_at timestamptz not null default now(),
  primary key (fight_id, turn, user_id)
);
create index predictions_user_idx on public.predictions (user_id) where correct is not null;
alter table public.predictions enable row level security;
create policy "predictions are visible to fighters" on public.predictions for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- Mentors: a veteran vouches for a newcomer.
-- ---------------------------------------------------------------------------
create table public.mentorships (
  mentee_id    uuid primary key references public.profiles (id) on delete cascade,
  mentor_id    uuid not null references public.profiles (id) on delete cascade,
  status       text not null default 'offered' check (status in ('offered', 'active', 'completed', 'declined')),
  fight_id     uuid references public.fights (id) on delete set null,
  created_at   timestamptz not null default now(),
  completed_at timestamptz,
  check (mentee_id <> mentor_id)
);
create index mentorships_mentor_idx on public.mentorships (mentor_id, status);
alter table public.mentorships enable row level security;
create policy "mentorships are visible to fighters" on public.mentorships for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- Seasons: a calendar month (UTC). Standings are respect gained in real fights.
-- ---------------------------------------------------------------------------
create table public.season_awards (
  season     text not null, -- 'YYYY-MM'
  place      integer not null check (place between 1 and 3),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  gained     integer not null,
  created_at timestamptz not null default now(),
  primary key (season, place)
);
alter table public.season_awards enable row level security;
create policy "season awards are visible to fighters" on public.season_awards for select to authenticated using (true);

create or replace function public.season_standings(p_start timestamptz, p_end timestamptz, p_limit integer default 50)
returns table (user_id uuid, gained integer, fights integer, wins integer)
language sql
stable
set search_path = public
as $$
  with sides as (
    select challenger_id as uid, respect_delta_a as delta, (winner_id = challenger_id) as won
      from fights where status = 'finished' and mode in ('live', 'card') and finished_at >= p_start and finished_at < p_end
    union all
    select opponent_id, respect_delta_b, (winner_id = opponent_id)
      from fights where status = 'finished' and mode in ('live', 'card') and finished_at >= p_start and finished_at < p_end
  )
  select s.uid, sum(coalesce(s.delta, 0))::integer, count(*)::integer, count(*) filter (where s.won)::integer
  from sides s join profiles p on p.id = s.uid and not p.is_house
  group by s.uid
  order by 2 desc, 4 desc, 3 asc
  limit p_limit;
$$;

-- ---------------------------------------------------------------------------
-- New scars and chronicle kinds
-- ---------------------------------------------------------------------------
alter table public.scars drop constraint scars_kind_check;
alter table public.scars add constraint scars_kind_check check (kind in (
  'first_blood', 'knockout_artist', 'comeback', 'giant_slayer', 'iron_jaw', 'full_distance',
  'house_cleaner', 'card_champion', 'sponsor', 'vouched_for', 'grudge_settled', 'war_hero'));

alter table public.chronicle drop constraint chronicle_kind_check;
alter table public.chronicle add constraint chronicle_kind_check check (kind in (
  'comeback', 'giant_slayer', 'named_finish', 'first_name', 'house_cleaner', 'card_champion',
  'keeper', 'hall', 'legend', 'season', 'grudge', 'war', 'mentor'));
