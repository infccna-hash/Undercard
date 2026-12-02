-- Undercard: combos
--
-- A turn is now a three-move combo from each fighter, played beat by beat.
--   fights.current_round      = the current TURN (1..5)
--   fight_moves.round         = the turn; beats holds the three moves (move = the first, kept for old readers)
--   fight_rounds.round        = the BEAT number across the whole fight (1..15); turn and beat say where it sits
--   fights.a_counter/b_counter = a counter earned on the last beat, carried into the next turn
--   combo_discoveries         = secret named combos each fighter has landed (only they can see theirs)

alter table public.fight_moves
  add column beats text[] check (
    beats is null or (
      cardinality(beats) = 3
      and beats <@ array['strike', 'heavy', 'block', 'grapple', 'feint']::text[]
    )
  );

alter table public.fights
  add column a_counter boolean not null default false,
  add column b_counter boolean not null default false;

alter table public.fight_rounds
  add column turn    integer,
  add column beat    integer,
  add column bonus_a integer not null default 0,
  add column bonus_b integer not null default 0,
  add column tags    jsonb not null default '[]'::jsonb;

create table public.combo_discoveries (
  user_id       uuid not null references public.profiles (id) on delete cascade,
  combo         text not null check (combo in ('one_two_bomb', 'shell_and_shove', 'smoke_and_mirrors', 'the_vice', 'bait_and_break')),
  fight_id      uuid references public.fights (id) on delete set null,
  discovered_at timestamptz not null default now(),
  primary key (user_id, combo)
);

alter table public.combo_discoveries enable row level security;
-- Secret knowledge: you only ever see the combos you found yourself.
create policy "own discoveries only" on public.combo_discoveries
  for select to authenticated using (user_id = (select auth.uid()));
