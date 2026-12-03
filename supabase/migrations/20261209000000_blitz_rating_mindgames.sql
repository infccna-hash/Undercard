-- Undercard: a rating of its own for blitz, and simultaneous ("mind games") fights.
--
--   profiles.blitz_rating      Elo for blitz fights; blitz no longer moves respect
--   fights.blitz_delta_a/b     what a finished blitz fight did to each rating
--   fights.simultaneous        both fighters pick their turn blind; it's revealed and played together

alter table public.profiles add column if not exists blitz_rating integer not null default 1000;
alter table public.fights add column if not exists blitz_delta_a integer;
alter table public.fights add column if not exists blitz_delta_b integer;
alter table public.fights add column if not exists simultaneous boolean not null default false;

-- settle_turn, as in 20261204000000_ring.sql, plus the blitz rating.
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
    blitz_delta_a   = case when v_finish is null then blitz_delta_a else coalesce((v_finish->>'blitz_delta_a')::integer, 0) end,
    blitz_delta_b   = case when v_finish is null then blitz_delta_b else coalesce((v_finish->>'blitz_delta_b')::integer, 0) end,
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
        if coalesce((s->>'blitz')::integer, 0) <> 0 then
          update profiles set blitz_rating = blitz_rating + (s->>'blitz')::integer where id = (s->>'user_id')::uuid;
        end if;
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
