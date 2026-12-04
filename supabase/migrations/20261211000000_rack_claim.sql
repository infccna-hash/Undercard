-- Undercard: the rack drop is written with the result.
--
--   fights.claimed_item   the piece this fight took off a house fighter's rack
--                         (null: not a house win, no piece at that tier, or
--                         somebody already held it)
--
-- settle_turn below is 20261209000000_blitz_rating_mindgames.sql word for word,
-- plus one block after the guard: on a finished house fight won by the
-- challenger it calls claim_item() itself and records the slug. Same input,
-- same boolean return, same expected_round guard, same stats and events.
--
-- Why inside settle_turn and not before it: claim_item used to run from
-- fight-service before settle_turn. If settle_turn then failed (UC-02 retry) or
-- lost (UC-04), the piece was already taken, and the retry's own claim came
-- back null, as if somebody else had beaten them to it.

alter table public.fights add column if not exists claimed_item text references public.items(slug);

-- claim_item was revoked from PUBLIC only. On Supabase, functions created in
-- public are also granted to anon and authenticated by default privileges, so
-- any signed-in fighter could call /rest/v1/rpc/claim_item with any owner and
-- take every piece. Same fix as UC-01: revoke from both roles by name.
--
-- The revoke only works for the role that owns the function: on the live
-- database claim_item was created by supabase_admin, so running this as
-- postgres printed "no privileges could be revoked" and changed nothing while
-- the migration still exited 0. Converge the owner first, then revoke, then
-- prove the result at the bottom of this file (it raises, it does not warn).
do $$
declare v_owner text;
begin
  select pg_get_userbyid(p.proowner) into v_owner
    from pg_proc p
   where p.oid = 'public.claim_item(text,int,uuid,uuid)'::regprocedure;
  if v_owner is not null and v_owner <> current_user then
    execute format('alter function public.claim_item(text,int,uuid,uuid) owner to %I', current_user);
  end if;
exception when insufficient_privilege then
  raise exception 'claim_item is owned by %, so % cannot take its grants back. Apply this migration as % (supabase_admin).',
    v_owner, current_user, v_owner;
end $$;

revoke execute on function public.claim_item(text, int, uuid, uuid) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke execute on function public.claim_item(text, int, uuid, uuid) from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_item(text, int, uuid, uuid) to service_role;
  end if;
end $$;

-- A piece leaves the pool exactly once. `owner_id ... on delete set null` means
-- a deleted profile hands the row back with owner_id null — so owner_id alone is
-- not enough to make a piece winnable. earned_at is the second lock: once a
-- piece has been earned it is never claimable again, whoever it was taken from.
create or replace function public.claim_item(p_handle text, p_tier int, p_owner uuid, p_fight uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slug text;
begin
  update public.items
     set owner_id = p_owner,
         fight_id = p_fight,
         earned_at = now()
   where fighter_handle = lower(p_handle)
     and tier = p_tier
     and owner_id is null
     and earned_at is null
  returning slug into v_slug;
  return v_slug; -- null means somebody else got there first
end $$;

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
  v_claimed text;
  v_house text;
  v_tier integer;
  v_winner uuid;
  v_challenger uuid;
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

  -- The rack. Decided here, from the fight row the guard above just locked, so
  -- the piece moves in the same transaction as the result: a failed or lost
  -- settle claims nothing, and a retried one can't find its own piece already
  -- gone. Whatever the caller put in finish.claimed_item is ignored.
  if v_finish is not null then
    select f.winner_id, f.challenger_id, f.tier, h.handle
      into v_winner, v_challenger, v_tier, v_house
      from fights f
      join profiles h on h.id = f.opponent_id and h.is_house
     where f.id = v_fight and f.mode = 'house';
    if v_house is not null and v_winner = v_challenger then
      v_claimed := claim_item(v_house, coalesce(v_tier, 1), v_challenger, v_fight);
      if v_claimed is not null then
        update fights set claimed_item = v_claimed where id = v_fight;
      end if;
    end if;
    v_finish := jsonb_set(v_finish, '{claimed_item}', coalesce(to_jsonb(v_claimed), 'null'::jsonb));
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

-- Proof, not intent. A revoke that could not run prints a warning and the
-- migration still exits 0 — that is exactly how the claim_item hole survived a
-- green run. These checks raise, so a wrong role stops the migration.
do $$
begin
  if has_function_privilege('authenticated', 'public.claim_item(text,int,uuid,uuid)', 'execute')
     or has_function_privilege('anon', 'public.claim_item(text,int,uuid,uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.settle_turn(jsonb)', 'execute')
     or has_function_privilege('anon', 'public.settle_turn(jsonb)', 'execute') then
    raise exception 'claim_item/settle_turn are still executable by anon or authenticated';
  end if;
  if not has_function_privilege('service_role', 'public.claim_item(text,int,uuid,uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.settle_turn(jsonb)', 'execute') then
    raise exception 'service_role lost execute on claim_item/settle_turn — the game could not settle a fight';
  end if;
end $$;
