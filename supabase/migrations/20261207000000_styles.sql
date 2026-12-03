-- Undercard: fighting styles, momentum, traps, reviews and the daily puzzle.
--
--   profiles.style      your fighting style; it unlocks one signature move
--   fights.a/b_style    styles locked in when the fight starts
--   fight_traps         the one trap each fighter may set per fight. Secret:
--                       only the fighter who set it can read it; the board only
--                       says that a trap is armed, never what it's for.
--   fight_reviews       the engine's verdict on each of your turns, cached
--   daily_puzzles       one position a day, the same for everyone
--   puzzle_solves       who solved which day (streaks)
--   Momentum and the armed-trap flag live in fights.board like the rest.

alter table public.profiles add column style text check (style in ('outfighter', 'wrestler', 'counterpuncher', 'brawler'));
alter table public.fights
  add column a_style text check (a_style in ('outfighter', 'wrestler', 'counterpuncher', 'brawler')),
  add column b_style text check (b_style in ('outfighter', 'wrestler', 'counterpuncher', 'brawler'));

alter table public.fight_moves drop constraint if exists fight_moves_move_check;
alter table public.fight_moves drop constraint if exists fight_moves_beats_check;
alter table public.fight_moves
  add constraint fight_moves_move_check check (move in ('advance', 'retreat', 'strike', 'heavy', 'grapple', 'feint', 'shove', 'block', 'rest', 'long_jab', 'throw', 'parry', 'charge', 'surge')),
  add constraint fight_moves_beats_check check (
    beats is null or (
      cardinality(beats) between 1 and 4
      and beats <@ array['advance', 'retreat', 'strike', 'heavy', 'grapple', 'feint', 'shove', 'block', 'rest', 'long_jab', 'throw', 'parry', 'charge', 'surge']::text[]
    )
  );
alter table public.rumours drop constraint if exists rumours_move_check;
alter table public.rumours drop constraint if exists rumours_after_move_check;

create table public.fight_traps (
  fight_id     uuid not null references public.fights (id) on delete cascade,
  side         text not null check (side in ('a', 'b')),
  action       text not null check (action in ('advance', 'retreat', 'strike', 'heavy', 'grapple', 'feint', 'shove', 'long_jab', 'throw', 'charge')),
  set_on_turn  integer not null,
  created_at   timestamptz not null default now(),
  primary key (fight_id, side) -- one per fighter per fight
);
alter table public.fight_traps enable row level security;
create policy "only the trapper knows" on public.fight_traps for select to authenticated
  using (exists (
    select 1 from public.fights f
    where f.id = fight_id
      and ((side = 'a' and f.challenger_id = auth.uid()) or (side = 'b' and f.opponent_id = auth.uid()))
  ));

create table public.fight_reviews (
  fight_id   uuid not null references public.fights (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  review     jsonb not null,
  created_at timestamptz not null default now(),
  primary key (fight_id, user_id)
);
alter table public.fight_reviews enable row level security;
create policy "your reviews are yours" on public.fight_reviews for select to authenticated using (user_id = auth.uid());

create table public.daily_puzzles (
  day        date primary key,
  puzzle     jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.daily_puzzles enable row level security; -- served by the server (the solution is in there)

create table public.puzzle_solves (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  day        date not null,
  attempts   integer not null default 0,
  solved_at  timestamptz,
  primary key (user_id, day)
);
alter table public.puzzle_solves enable row level security;
create policy "your solves are yours" on public.puzzle_solves for select to authenticated using (user_id = auth.uid());
-- Where you are in today's puzzle (after a right first move), so a refresh doesn't lose it.
alter table public.puzzle_solves add column progress jsonb;

-- ---------------------------------------------------------------------------
-- The house, with styles. Coin Flip and Mirror Man fight without one.
-- ---------------------------------------------------------------------------
update public.profiles set house_tell = case handle
  when 'the_wall'     then 'Counterpuncher. Covers up or parries almost every turn. A parry eats strikes; a grapple, a feint or a shove breaks it.'
  when 'haymaker'     then 'Slugger. Charges in from three squares and throws a heavy whenever he''s close. Keep your guard up when he''s next to you.'
  when 'the_liar'     then 'Outfighter. Long jabs from three squares, feints at every guard and backs off. Make him come to you.'
  when 'clinch_king'  then 'Wrestler. Wants you tied up on the ropes, and his throw takes him off them. Make him pay for stepping in.'
  when 'counterpunch' then 'Counterpuncher. Thinks three turns ahead and waits on a parry. Don''t throw strikes into it.'
  when 'old_timer'    then 'Outfighter. Reads the whole ring three turns deep and sets his trap where you''re going. Every mistake costs you.'
  when 'the_keeper'   then 'Counterpuncher. Sees every line you could take, three turns deep, and almost never slips. Find the one he can''t answer.'
  else house_tell end
where is_house;
