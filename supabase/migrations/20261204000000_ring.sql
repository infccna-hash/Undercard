-- Undercard: the ring. Fights become turn-based with nothing hidden.
--
--   Fighters take turns. On your turn you take one or two actions; the other
--   fighter sees exactly what happened before answering. Fighters stand on a
--   seven-square line, so distance and the ropes matter.
--
--   fights.board              the whole position (both fighters' hp, stamina,
--                             square, guard, counter...; whose turn; turn number;
--                             steps logged so far). hp/stamina columns stay in sync.
--   fights.current_round      the turn number (1, 2, 3...). Whose turn it is lives
--                             in board.toMove; the challenger always opens.
--   fight_moves               one row per turn, by the fighter who moved:
--                             beats = the one or two actions they took
--   fight_rounds              one row per action: actor, what they did, the board
--                             right after it. move_a/move_b hold the action in the
--                             actor's column and 'wait' in the other.
--
-- Nothing is secret any more, so fight_moves no longer needs to hide anything
-- from the opponent (the policy stays: there's nothing to gain from reading it).

alter table public.fights add column board jsonb;

alter table public.fight_moves drop constraint if exists fight_moves_move_check;
alter table public.fight_moves drop constraint if exists fight_moves_beats_check;
alter table public.fight_moves
  add constraint fight_moves_move_check check (move in ('advance', 'retreat', 'strike', 'heavy', 'grapple', 'feint', 'shove', 'block', 'rest')),
  add constraint fight_moves_beats_check check (
    beats is null or (
      cardinality(beats) between 1 and 2
      and beats <@ array['advance', 'retreat', 'strike', 'heavy', 'grapple', 'feint', 'shove', 'block', 'rest']::text[]
    )
  );

alter table public.fight_rounds
  add column actor text check (actor in ('a', 'b')),
  add column board jsonb;

-- Rumours talk about the new actions.
alter table public.rumours drop constraint if exists rumours_move_check;
alter table public.rumours drop constraint if exists rumours_after_move_check;
alter table public.rumours
  add constraint rumours_move_check check (move in ('advance', 'retreat', 'strike', 'heavy', 'grapple', 'feint', 'shove', 'block', 'rest')),
  add constraint rumours_after_move_check check (after_move in ('advance', 'retreat', 'strike', 'heavy', 'grapple', 'feint', 'shove', 'block', 'rest'));

-- Fights already running carry on under the new rules from where their health
-- and stamina stand: back to the starting squares, challenger to move. Half-
-- played combos are dropped.
delete from public.fight_moves m using public.fights f where m.fight_id = f.id and f.status = 'active';
update public.fights f set
  current_round = 1,
  a_stamina = 10,
  b_stamina = 10,
  board = jsonb_build_object(
    'a', jsonb_build_object('hp', f.a_hp, 'maxHp', f.a_max_hp, 'stamina', 10, 'pos', 1, 'guard', false, 'open', false, 'counter', false, 'tied', false, 'chain', '[]'::jsonb),
    'b', jsonb_build_object('hp', f.b_hp, 'maxHp', f.b_max_hp, 'stamina', 10, 'pos', 5, 'guard', false, 'open', false, 'counter', false, 'tied', false, 'chain', '[]'::jsonb),
    'toMove', 'a',
    'turn', 1,
    'steps', coalesce((select max(r.round) from public.fight_rounds r where r.fight_id = f.id), 0)
  ),
  last_action_at = now()
where f.status = 'active';

-- ---------------------------------------------------------------------------
-- settle_turn: same contract as before, plus the board.
--   rounds[] may carry actor and board; state may carry board.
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
                              bonus_a, bonus_b, tags, exchange, narration, a_hp, b_hp, a_stamina, b_stamina, actor, board)
    select v_fight, r.round, r.turn, r.beat, r.move_a, r.move_b, r.damage_to_a, r.damage_to_b,
           coalesce(r.bonus_a, 0), coalesce(r.bonus_b, 0), coalesce(r.tags, '[]'::jsonb), r.exchange, r.narration,
           r.a_hp, r.b_hp, r.a_stamina, r.b_stamina, r.actor, r.board
    from jsonb_to_recordset(p->'rounds') as r(
      round integer, turn integer, beat integer, move_a text, move_b text, damage_to_a integer, damage_to_b integer,
      bonus_a integer, bonus_b integer, tags jsonb, exchange text, narration text,
      a_hp integer, b_hp integer, a_stamina integer, b_stamina integer, actor text, board jsonb);
  end if;

  update fights set
    a_hp       = coalesce((v_state->>'a_hp')::integer, a_hp),
    b_hp       = coalesce((v_state->>'b_hp')::integer, b_hp),
    a_stamina  = coalesce((v_state->>'a_stamina')::integer, a_stamina),
    b_stamina  = coalesce((v_state->>'b_stamina')::integer, b_stamina),
    a_counter  = coalesce((v_state->>'a_counter')::boolean, a_counter),
    b_counter  = coalesce((v_state->>'b_counter')::boolean, b_counter),
    board      = coalesce(v_state->'board', board),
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
    insert into events (kind, fight_id, payload)
    values ('turn_resolved', v_fight, jsonb_build_object('turn', v_round, 'to_move', v_state->'board'->>'toMove'));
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
-- The house, retold for the ring. Each one thinks; each one has a habit.
-- ---------------------------------------------------------------------------
update public.profiles set house_tell = case handle
  when 'coin_flip'    then 'Barely thinks. Takes whatever''s in front of him. Good for learning the ring.'
  when 'the_wall'     then 'Covers up almost every turn. A guard doesn''t stop a grapple, a feint or a shove.'
  when 'haymaker'     then 'Throws a heavy whenever he''s close enough. Have your guard up when he''s next to you and he hands you a counter.'
  when 'the_liar'     then 'Feints at every guard and backs off a lot. Don''t cover up against him; make him come to you.'
  when 'clinch_king'  then 'Wants you tied up against the ropes. He needs to be right next to you, so make him pay for stepping in.'
  when 'mirror_man'   then 'Thinks one turn ahead and plays it straight. Beat him by thinking two.'
  when 'counterpunch' then 'Thinks three turns ahead and loves a counter. Don''t throw heavies into his guard.'
  when 'old_timer'    then 'Reads the whole ring three turns deep. Every mistake costs you.'
  when 'the_keeper'   then 'Keeps the book. Sees every line you could take, three turns deep, and almost never slips. Find the one he can''t answer.'
  else house_tell end
where is_house;
