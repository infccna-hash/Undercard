import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Fight, FightMode, Profile } from "@/lib/types";
import { botPlanFor, ghostIsReady } from "./opponents";
import { CHAMPION_HANDLE, tierProblem } from "./campaign";
import { loadCampaign } from "./campaigns";
import { CHAMPION_TIER } from "./bots";
import { pickTrap } from "./ring-ai";
import { houseStyleOf } from "./bots";
import { fightEdges } from "./board";
import { exchangePlanProblem, playExchange } from "./exchange";
import { boardOf } from "./board";
import { CHALLENGE_EXPIRY_HOURS, SLOW_DOWN, allow, eitherBlocked, liveFightIsRated } from "./safety";
import { usableSkills } from "./skills";
import { afterDiscovery } from "./cult";
import { drainEvents, emit } from "./outbox";
import { isHourOpen } from "@/lib/cult";
import { currentWeekStart } from "@/lib/week";
import {
  RULES,
  addBruises,
  bruisesGained,
  edgesFor,
  eloDelta,
  freshFighter,
  healBruises,
  isPlan,
  newBoard,
  outcomeOf,
  playTurn,
  ruleForWeek,
  whyNot,
  beginTurn,
  applyAction,
  TRAPPABLE,
  legalPlans,
  type Action,
  type Board,
  type FighterState,
  type Edge,
  type NamedCombo,
  type Side,
} from "./engine";

/**
 * All fight state transitions. Callers must have verified who the user is;
 * these functions verify what that user is allowed to do.
 *
 * Settlement: a turn is moved forward only by the settle_turn() database
 * function, which logs the beats, writes the fight's new state, applies both
 * fighters' stats (when the fight ends) and records an outbox event in one
 * transaction. If anything fails, nothing changes and the turn can be played
 * again; if someone else got there first, it returns false. Everything that
 * follows from a result (scars, notifications, wars, grudges...) runs from the
 * outbox (outbox.ts), so a crash between the two can't lose it.
 */

/** Seconds each side gets to answer a turn. */
export const TURN_SECONDS = { quick: 45, newcomer: 12 * 3600, standard: RULES.forfeitHours * 3600 } as const;
/** A quick challenge has to be picked up while both fighters are still around. */
export const QUICK_CHALLENGE_MINUTES = 10;

export const isNewcomer = (p: Pick<Profile, "wins" | "losses" | "draws">) => p.wins + p.losses + p.draws < 5;
export const currentRule = (now = new Date()) => ruleForWeek(currentWeekStart(now));

type Result = { ok: true } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });

const UNIQUE_VIOLATION = "23505";

export function stateFor(f: Fight, side: "a" | "b"): FighterState {
  return side === "a"
    ? { hp: f.a_hp ?? 0, maxHp: f.a_max_hp ?? 0, stamina: f.a_stamina ?? 0 }
    : { hp: f.b_hp ?? 0, maxHp: f.b_max_hp ?? 0, stamina: f.b_stamina ?? 0 };
}

export { boardOf };

/** Whose move it is: "a" (the challenger) or "b". */
export const toMoveOf = (f: Fight): Side => boardOf(f).toMove;

/** Why an action can't be taken: in words, for error messages. */
export const WHY_TEXT = {
  reach: "They're out of reach for that.",
  stamina: "You don't have the stamina for that.",
  blocked_square: "You're already right on top of them.",
  ropes: "You're on the ropes. There's nowhere to step back to.",
  tied: "You're tied up. You can't step back this turn.",
  pinned: "They're already on the ropes. You can't shove them any further.",
  turn_over: "That's more than this turn allows.",
  no_heavy_twice: "One heavy a turn.",
  not_your_style: "That's another style's move.",
  momentum: "You need a full momentum meter to surge.",
  too_close: "You're too close for that.",
  not_equipped: "You didn't bring that into the ring.",
  used: "You've already used that this fight.",
  once_a_turn: "Only once a turn.",
} as const;

export function sideOf(f: Fight, userId: string): "a" | "b" | null {
  if (f.challenger_id === userId) return "a";
  if (f.opponent_id === userId) return "b";
  return null;
}

export function currentBruises(p: Profile) {
  const hours = (Date.now() - new Date(p.bruises_at).getTime()) / 3_600_000;
  return healBruises(p.bruises, hours);
}

async function loadFight(id: string) {
  const db = createAdminClient();
  const { data } = await db.from("fights").select("*").eq("id", id).maybeSingle<Fight>();
  return data;
}

export async function createChallenge(
  challenger: Profile,
  opponentHandle: string,
  opts: { quick?: boolean; simultaneous?: boolean } = {},
): Promise<Result & { fightId?: string }> {
  const db = createAdminClient();
  const handle = opponentHandle.trim().toLowerCase().replace(/^@/, "");
  const { data: opponent } = await db.from("profiles").select("*").eq("handle", handle).maybeSingle<Profile>();
  if (!opponent) return fail(`No fighter goes by @${handle}.`);
  if (opponent.id === challenger.id) return fail("You can't call yourself out.");
  if (opponent.is_house) return fail(`${opponent.display_name ?? "House fighters"} only spars in The Basement. Head to the gym to fight them.`);
  if (await eitherBlocked(challenger.id, opponent.id)) return fail(`@${handle} isn't taking challenges from you.`);
  const limit = opts.quick ? "quick" : "challenge";
  if (!(await allow(limit, challenger.id))) return fail(SLOW_DOWN[limit]);

  // Same-chapter fights are tagged so they show up on the chapter page.
  const { data: memberships } = await db
    .from("chapter_members")
    .select("chapter_id, user_id")
    .in("user_id", [challenger.id, opponent.id]);
  const mine = memberships?.find((m) => m.user_id === challenger.id)?.chapter_id;
  const theirs = memberships?.find((m) => m.user_id === opponent.id)?.chapter_id;

  const { data, error } = await db
    .from("fights")
    .insert({
      challenger_id: challenger.id,
      opponent_id: opponent.id,
      chapter_id: mine && mine === theirs ? mine : null,
      quick: !!opts.quick,
      simultaneous: !!opts.simultaneous && !opts.quick,
      turn_seconds: opts.quick
        ? TURN_SECONDS.quick
        : isNewcomer(challenger) || isNewcomer(opponent)
          ? TURN_SECONDS.newcomer
          : TURN_SECONDS.standard,
    })
    .select("id")
    .single();
  if (error?.code === UNIQUE_VIOLATION) return fail(`You already have an open fight with @${handle}.`);
  if (error) return fail("Couldn't send the challenge. Try again.");
  await emit("challenge_sent", data.id, { from: challenger.id, to: opponent.id, quick: !!opts.quick });
  await drainEvents();
  return { ok: true, fightId: data.id };
}

export async function acceptChallenge(user: Profile, fightId: string): Promise<Result> {
  const db = createAdminClient();
  const fight = await loadFight(fightId);
  if (!fight || fight.opponent_id !== user.id) return fail("That challenge isn't addressed to you.");
  if (fight.status !== "pending") return fail("That challenge is no longer open.");
  const age = Date.now() - new Date(fight.created_at).getTime();
  if (fight.quick ? age > QUICK_CHALLENGE_MINUTES * 60_000 : age > CHALLENGE_EXPIRY_HOURS * 3_600_000) {
    await db.from("fights").update({ status: "cancelled", end_reason: "expired", finished_at: new Date().toISOString() }).eq("id", fightId).eq("status", "pending");
    return fail(fight.quick ? "That blitz fight went cold. Call them out again." : "That challenge has expired. Call them out yourself.");
  }
  if (await eitherBlocked(fight.challenger_id, user.id)) return fail("That challenge is no longer open.");

  const { data: challenger } = await db.from("profiles").select("*").eq("id", fight.challenger_id).single<Profile>();
  if (!challenger) return fail("The challenger's profile is gone.");

  const [skA, skB] = await Promise.all([usableSkills(challenger), usableSkills(user)]);
  const a = freshFighter(currentBruises(challenger), skA);
  const b = freshFighter(currentBruises(user), skB);
  const now = new Date().toISOString();

  const { data } = await db
    .from("fights")
    .update({
      status: "active",
      a_skills: skA,
      b_skills: skB,
      a_style: challenger.style,
      b_style: user.style,
      // The stable: who each side sent in. Neither can switch fighters while
      // this fight is open (switch_fighter refuses), so these stay true.
      a_fighter_id: challenger.active_fighter_id ?? null,
      b_fighter_id: user.active_fighter_id ?? null,
      rule_key: currentRule(),
      current_round: 1,
      // Farming guard: the same two fighters only move respect a few times a day.
      rated: fight.mode === "live" ? await liveFightIsRated(fight.challenger_id, user.id) : fight.rated,
      a_hp: a.hp, a_max_hp: a.maxHp, a_stamina: a.stamina,
      b_hp: b.hp, b_max_hp: b.maxHp, b_stamina: b.stamina,
      board: { ...newBoard(a.maxHp, b.maxHp), steps: 0 },
      accepted_at: now,
      last_action_at: now,
    })
    .eq("id", fightId)
    .eq("status", "pending")
    .select("id");
  if (!data?.length) return fail("That challenge is no longer open.");
  await emit("challenge_accepted", fightId, { from: user.id, to: fight.challenger_id });
  await drainEvents();
  return { ok: true };
}

export async function closeChallenge(user: Profile, fightId: string, how: "declined" | "cancelled"): Promise<Result> {
  const db = createAdminClient();
  const fight = await loadFight(fightId);
  const allowed = how === "declined" ? fight?.opponent_id === user.id : fight?.challenger_id === user.id;
  if (!fight || !allowed) return fail("You can't do that to this challenge.");
  const { data } = await db
    .from("fights")
    .update({ status: how, finished_at: new Date().toISOString() })
    .eq("id", fightId)
    .eq("status", "pending")
    .select("id");
  return data?.length ? { ok: true } : fail("That challenge is no longer open.");
}

/**
 * Take your turn: one or two actions, played at once. Fighters alternate, and
 * nothing is hidden, so the result is final the moment it's in.
 */
export async function submitMove(user: Profile, fightId: string, move: string | string[], trap?: string | null): Promise<Result> {
  const plan = (Array.isArray(move) ? move : [move]) as string[];
  if (!isPlan(plan)) return fail("Pick one or two actions.");
  if (trap && !(TRAPPABLE as readonly string[]).includes(trap)) return fail("You can't set a trap for that.");
  const db = createAdminClient();
  const fight = await loadFight(fightId);
  if (!fight) return fail("Fight not found.");
  const side = sideOf(fight, user.id);
  if (!side) return fail("You're not in this fight.");
  if (fight.status !== "active") return fail("This fight isn't live.");
  const practice = fight.mode === "house" || fight.mode === "ghost";
  if (practice && side !== "a") return fail("Your ghost fights this one on its own.");
  if (fight.simultaneous) return lockInExchange(fight, user, side, plan as Action[]);
  const board = boardOf(fight);
  if (board.toMove !== side) return fail("It's not your move. Wait for them.");
  const edges = fightEdges(fight);
  const why = planProblem(board, plan, edges[side], edges[side === "a" ? "b" : "a"]);
  if (why) return fail(why);
  if (trap && board[side].trapUsed) return fail("You've already used your trap this fight.");

  const { error } = await db.from("fight_moves").insert({
    fight_id: fight.id,
    round: fight.current_round,
    fighter_id: user.id,
    move: plan[0],
    beats: plan,
  });
  if (error?.code === UNIQUE_VIOLATION) return fail("You've already moved this turn.");
  if (error) return fail("Couldn't make your move. Try again.");
  if (trap) {
    // Secret: only you can read this row. The board will only say a trap is armed.
    const { error: trapError } = await db.from("fight_traps").insert({ fight_id: fight.id, side, action: trap, set_on_turn: fight.current_round });
    if (trapError) {
      await db.from("fight_moves").delete().eq("fight_id", fight.id).eq("round", fight.current_round).eq("fighter_id", user.id);
      return fail("You've already used your trap this fight.");
    }
  }

  await resolveIfReady(fight.id);
  return { ok: true };
}

/** Why a plan can't be played from this board, in words, or null if it can. */
export function planProblem(board: Board, plan: readonly Action[], edgesMe: Edge[], edgesThem: Edge[]): string | null {
  let cur = beginTurn(board, edgesMe);
  for (let i = 0; i < plan.length; i++) {
    const why = whyNot(cur, plan[i], edgesMe, plan.slice(0, i));
    if (why) return WHY_TEXT[why];
    const step = applyAction(cur, plan[i], edgesMe, edgesThem, plan.slice(0, i));
    cur = step.after;
    if ((cur.a.hp <= 0 || cur.b.hp <= 0) && i < plan.length - 1) return "They're already down.";
  }
  return null;
}

/**
 * Start a practice fight: against a house fighter, or against a real player's ghost.
 * It starts at once (no accept), and only the first one per opponent per 24 hours is rated.
 */
export async function startPracticeFight(
  user: Profile,
  opponentHandle: string,
  mode: "house" | "ghost",
  tier = 1,
): Promise<Result & { fightId?: string }> {
  const db = createAdminClient();
  if (mode === "ghost" || !Number.isInteger(tier) || tier < 1 || tier > CHAMPION_TIER) tier = 1;
  const handle = opponentHandle.trim().toLowerCase().replace(/^@/, "");
  const { data: opponent } = await db.from("profiles").select("*").eq("handle", handle).maybeSingle<Profile>();
  if (!opponent) return fail(`No fighter goes by @${handle}.`);
  if (opponent.id === user.id) return fail("You can't fight your own ghost. Yet.");
  if (mode === "house" && !opponent.is_house) return fail("That's a real fighter. Call them out, or fight their ghost.");
  // The championship is the one way to the Keeper outside the Hour.
  if (mode === "house" && opponent.house_hidden && !isHourOpen() && tier !== CHAMPION_TIER) return fail("The door is closed. It isn't the Hour.");
  if (mode === "house" && tier === CHAMPION_TIER && opponent.handle !== CHAMPION_HANDLE) return fail("The championship is fought against the Keeper.");
  if (mode === "ghost") {
    if (opponent.is_house) return fail("House fighters don't leave ghosts.");
    const { ready } = await ghostIsReady(opponent.id);
    if (!ready) return fail(`${opponent.display_name ?? "@" + opponent.handle} hasn't fought enough rounds to leave a ghost yet.`);
  }

  // Resume a practice fight that's already running against this opponent.
  const { data: running } = await db
    .from("fights")
    .select("id")
    .eq("challenger_id", user.id)
    .eq("opponent_id", opponent.id)
    .eq("status", "active")
    .eq("mode", mode)
    .maybeSingle();
  if (running) return { ok: true, fightId: running.id as string };

  if (mode === "house" && (!opponent.house_hidden || tier === CHAMPION_TIER)) {
    const why = tierProblem(await loadCampaign(user.id), opponent.id, tier);
    if (why) return fail(why);
  }

  const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const { data: recentRated } = await db
    .from("fights")
    .select("id")
    .eq("challenger_id", user.id)
    .eq("opponent_id", opponent.id)
    .eq("mode", mode)
    .eq("status", "finished")
    .eq("rated", true)
    .gt("finished_at", since)
    .limit(1);

  const [skA, skB] = await Promise.all([usableSkills(user), usableSkills(opponent)]);
  const a = freshFighter(currentBruises(user), skA);
  const b = freshFighter(0, skB); // house fighters and ghosts start unmarked
  const now = new Date().toISOString();
  const { data, error } = await db
    .from("fights")
    .insert({
      challenger_id: user.id,
      opponent_id: opponent.id,
      a_fighter_id: user.active_fighter_id ?? null,
      mode,
      tier,
      a_skills: skA,
      b_skills: skB,
      a_style: user.style,
      b_style: opponent.is_house ? houseStyleOf(opponent) : opponent.style,
      rule_key: currentRule(),
      rated: !recentRated?.length,
      status: "active",
      current_round: 1,
      a_hp: a.hp, a_max_hp: a.maxHp, a_stamina: a.stamina,
      b_hp: b.hp, b_max_hp: b.maxHp, b_stamina: b.stamina,
      board: { ...newBoard(a.maxHp, b.maxHp), steps: 0 },
      accepted_at: now,
      last_action_at: now,
    })
    .select("id")
    .single();
  if (error?.code === UNIQUE_VIOLATION) return startPracticeFight(user, opponentHandle, mode, tier);
  if (error) return fail("Couldn't start the fight. Try again.");
  return { ok: true, fightId: data.id };
}

/** Walk away from a practice fight. It counts as a loss. */
export async function throwInTowel(user: Profile, fightId: string): Promise<Result> {
  const fight = await loadFight(fightId);
  if (!fight || fight.challenger_id !== user.id) return fail("You can't do that here.");
  if (fight.status !== "active" || (fight.mode !== "house" && fight.mode !== "ghost")) {
    return fail("Only practice fights can be walked away from.");
  }
  const done = await finishFight(fight, "b", "towel", fight.current_round);
  if (done) await drainEvents();
  return done ? { ok: true } : fail("This fight already ended.");
}

/**
 * If the fighter to move has made their move, play it. In a practice fight the
 * house fighter or ghost answers straight away. Safe to call repeatedly.
 */
/* ------------------------------------------------------------------ */
/* Mind games: both fighters lock in blind, then the exchange plays    */
/* out (exchange.ts). Each side's plan stays secret (RLS on            */
/* fight_moves) until both are in.                                     */
/* ------------------------------------------------------------------ */

async function lockInExchange(fight: Fight, user: Profile, side: Side, plan: Action[]): Promise<Result> {
  const board = boardOf(fight);
  const why = exchangePlanProblem(board, side, plan, fightEdges(fight));
  if (why) return fail(WHY_TEXT[why as keyof typeof WHY_TEXT] ?? why);
  const { error } = await createAdminClient().from("fight_moves").insert({ fight_id: fight.id, round: fight.current_round, fighter_id: user.id, move: plan[0], beats: plan });
  if (error?.code === UNIQUE_VIOLATION) return fail("You've already locked in this exchange.");
  if (error) return fail("Couldn't lock in. Try again.");
  await resolveExchange(fight.id);
  return { ok: true };
}

export async function resolveExchange(fightId: string): Promise<void> {
  const db = createAdminClient();
  const fight = await loadFight(fightId);
  if (!fight || fight.status !== "active" || !fight.simultaneous) return;
  const { data: moves } = await db.from("fight_moves").select("fighter_id, beats, move").eq("fight_id", fight.id).eq("round", fight.current_round);
  const planOf = (id: string) => {
    const m = (moves ?? []).find((x) => x.fighter_id === id);
    return m ? (((m.beats as string[] | null) ?? [m.move]) as Action[]) : null;
  };
  const pa = planOf(fight.challenger_id), pb = planOf(fight.opponent_id);
  if (!pa || !pb) return; // still waiting for one of them

  const board = boardOf(fight);
  const turn = fight.current_round;
  const ex = playExchange(board, { a: pa, b: pb }, fightEdges(fight));
  const rounds = ex.steps.map((st, i) => ({
    round: board.steps + i + 1,
    turn: ex.turnOf[i],
    beat: i + 1,
    actor: st.side,
    move_a: st.side === "a" ? st.action : "wait",
    move_b: st.side === "b" ? st.action : "wait",
    damage_to_a: st.side === "b" ? st.damage : st.selfDamage,
    damage_to_b: st.side === "a" ? st.damage : st.selfDamage,
    bonus_a: 0,
    bonus_b: 0,
    tags: st.tags.map((tag) => ({ ...tag, side: st.side })),
    exchange: st.damage > 0 ? st.side : "standoff",
    narration: st.narration,
    a_hp: st.after.a.hp,
    b_hp: st.after.b.hp,
    a_stamina: st.after.a.stamina,
    b_stamina: st.after.b.stamina,
    board: st.after,
  }));
  const after = { ...ex.after, steps: board.steps + ex.steps.length };
  const state = {
    a_hp: after.a.hp, a_stamina: after.a.stamina,
    b_hp: after.b.hp, b_stamina: after.b.stamina,
    a_counter: after.a.counter, b_counter: after.b.counter,
    board: after,
  };
  const settled = ex.outcome.over
    ? await finishFight(fight, ex.outcome.winner, ex.outcome.reason, turn, rounds, state)
    : await settle({ fight_id: fight.id, expected_round: turn, rounds, state, next_round: after.turn });
  if (!settled) return;
  for (const l of ex.landed) await recordDiscoveries(fight, l.side, l.combo);
  await drainEvents();
}

/** In a mind-games fight: have I locked in this exchange, and have they? */
export async function exchangeStatus(fight: Fight, userId: string) {
  const { data } = await createAdminClient().from("fight_moves").select("fighter_id").eq("fight_id", fight.id).eq("round", fight.current_round);
  const ids = new Set((data ?? []).map((m) => m.fighter_id as string));
  const them = fight.challenger_id === userId ? fight.opponent_id : fight.challenger_id;
  return { mine: ids.has(userId), theirs: ids.has(them) };
}

export async function resolveIfReady(fightId: string, depth = 0): Promise<void> {
  const db = createAdminClient();
  const fight = await loadFight(fightId);
  if (!fight || fight.status !== "active") return;
  const practice = fight.mode === "house" || fight.mode === "ghost";

  const board = boardOf(fight);
  const turn = fight.current_round;
  const mover = board.toMove;
  const moverId = mover === "a" ? fight.challenger_id : fight.opponent_id;
  const { data: moves } = await db
    .from("fight_moves")
    .select("fighter_id, move, beats")
    .eq("fight_id", fight.id)
    .eq("round", turn)
    .eq("fighter_id", moverId);
  let plan = ((moves?.[0]?.beats as string[] | null) ?? (moves?.[0] ? [moves[0].move] : null)) as Action[] | null;

  const edges = fightEdges(fight);
  const [edgesMe, edgesThem] = mover === "a" ? [edges.a, edges.b] : [edges.b, edges.a];
  const other = mover === "a" ? "b" : "a";

  if (!plan && practice && mover === "b") {
    const { data: opp } = await db.from("profiles").select("*").eq("id", fight.opponent_id).single<Profile>();
    if (!opp) return;
    plan = await botPlanFor(fight, opp, board);
    const { error } = await db.from("fight_moves").insert({ fight_id: fight.id, round: turn, fighter_id: opp.id, move: plan[0], beats: plan });
    if (error && error.code !== UNIQUE_VIOLATION) return;
    // The house sets its trap too, on the answer it expects from you.
    if (!board.b.trapUsed && opp.house_style !== "random") {
      const preview = playTurn(board, plan, edgesMe, edgesThem);
      const trapFor = preview.outcome.over ? null : pickTrap(preview.after, edges, "b");
      if (trapFor) await db.from("fight_traps").insert({ fight_id: fight.id, side: "b", action: trapFor, set_on_turn: turn });
    }
  }
  if (!plan) return;

  // Traps: mine if I set one this turn; theirs if they set it at the end of their last turn.
  const { data: trapRows } = await db.from("fight_traps").select("side, action, set_on_turn").eq("fight_id", fight.id);
  const traps = (trapRows ?? []) as { side: Side; action: Action; set_on_turn: number }[];
  const setTrap = traps.find((x) => x.side === mover && x.set_on_turn === turn)?.action ?? null;
  const theirTrap = board[other].trap ? (traps.find((x) => x.side === other && x.set_on_turn === turn - 1)?.action ?? null) : null;
  if (planProblem(board, plan, edgesMe, edgesThem)) {
    // The board moved on under a stale move (shouldn't happen): drop it so they can move again.
    await db.from("fight_moves").delete().eq("fight_id", fight.id).eq("round", turn).eq("fighter_id", moverId);
    return;
  }
  const t = playTurn(board, plan, edgesMe, edgesThem, { setTrap: board[mover].trapUsed ? null : setTrap, theirTrap });

  const rounds = t.steps.map((st, i) => ({
    round: board.steps + i + 1,
    turn,
    beat: i + 1,
    actor: mover,
    move_a: mover === "a" ? st.action : "wait",
    move_b: mover === "b" ? st.action : "wait",
    damage_to_a: mover === "b" ? st.damage : st.selfDamage,
    damage_to_b: mover === "a" ? st.damage : st.selfDamage,
    bonus_a: 0,
    bonus_b: 0,
    tags: st.tags.map((tag) => ({ ...tag, side: mover })),
    exchange: st.damage > 0 ? mover : "standoff",
    narration: st.narration,
    a_hp: st.after.a.hp,
    b_hp: st.after.b.hp,
    a_stamina: st.after.a.stamina,
    b_stamina: st.after.b.stamina,
    board: st.after,
  }));
  const after = { ...t.after, steps: board.steps + t.steps.length };
  const state = {
    a_hp: after.a.hp, a_stamina: after.a.stamina,
    b_hp: after.b.hp, b_stamina: after.b.stamina,
    a_counter: after.a.counter, b_counter: after.b.counter,
    board: after,
  };

  const settled = t.outcome.over
    ? await finishFight(fight, t.outcome.winner, t.outcome.reason, turn, rounds, state)
    : await settle({ fight_id: fight.id, expected_round: turn, rounds, state, next_round: turn + 1 });
  if (!settled) return; // another request played this turn first, or it failed and can be retried

  if (t.landed) await recordDiscoveries(fight, mover, t.landed);
  await drainEvents();
  if (practice && !t.outcome.over && after.toMove === "b" && depth < 2) await resolveIfReady(fight.id, depth + 1);
}

/** The one write that moves a fight forward. See the note at the top of this file. */
async function settle(p: Record<string, unknown>): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("settle_turn", { p });
  if (error) {
    console.error("settle_turn failed", error);
    return false;
  }
  const v = Array.isArray(data) ? (data[0] as { settle_turn?: boolean } | undefined)?.settle_turn ?? data[0] : data;
  return v === true;
}

/** A named combo landed by a real person (not a house fighter, not a ghost) is theirs to keep. */
async function recordDiscoveries(fight: Fight, side: Side, combo: NamedCombo) {
  if (side === "b" && (fight.mode === "house" || fight.mode === "ghost")) return;
  const userId = side === "a" ? fight.challenger_id : fight.opponent_id;
  const { error } = await createAdminClient().from("combo_discoveries").insert({ user_id: userId, combo, fight_id: fight.id });
  if (error) return; // already known
  try {
    await afterDiscovery(userId, combo, fight.id);
  } catch (e) {
    console.error("afterDiscovery failed", e);
  }
}

/** In a blitz fight, running out of time this many turns in a row loses the fight (the turns before are covered up for you). */
export const BLITZ_MISSES = 3;

/**
 * A blitz turn clock ran out. Either fighter's screen can call this (it's
 * idempotent): the late fighter covers up automatically, and after
 * BLITZ_MISSES of those in a row they lose by forfeit. Nobody loses a fight to
 * one slow tap.
 */
export async function blitzTimeout(user: Profile, fightId: string): Promise<Result & { forfeit?: boolean }> {
  const db = createAdminClient();
  const fight = await loadFight(fightId);
  if (!fight || !fight.quick || fight.status !== "active") return fail("Nothing to time out.");
  if (!sideOf(fight, user.id)) return fail("You're not in this fight.");
  if (forfeitAvailableAt(fight).getTime() > Date.now()) return fail("There's still time on the clock.");
  const board = boardOf(fight);
  const late = board.toMove;
  const lateId = late === "a" ? fight.challenger_id : fight.opponent_id;

  const { data: recent } = await db
    .from("fight_moves")
    .select("auto, round")
    .eq("fight_id", fight.id)
    .eq("fighter_id", lateId)
    .order("round", { ascending: false })
    .limit(BLITZ_MISSES - 1);
  const misses = (recent ?? []).length === BLITZ_MISSES - 1 && (recent ?? []).every((m) => m.auto);
  if (misses) {
    const done = await finishFight(fight, late === "a" ? "b" : "a", "forfeit", fight.current_round);
    if (done) await drainEvents();
    return done ? { ok: true, forfeit: true } : fail("This fight already ended.");
  }

  const edges = fightEdges(fight);
  const them = late === "a" ? "b" : "a";
  const plan: Action[] = planProblem(board, ["block"], edges[late], edges[them]) ? legalPlans(board, edges[late], edges[them])[0] : ["block"];
  const { error } = await db.from("fight_moves").insert({ fight_id: fight.id, round: fight.current_round, fighter_id: lateId, move: plan[0], beats: plan, auto: true });
  if (error && error.code !== UNIQUE_VIOLATION) return fail("Couldn't play the turn. Try again.");
  await resolveIfReady(fight.id);
  return { ok: true };
}

/** If it's the other fighter's move and their clock has run out, you can claim the win. */
export async function claimForfeit(user: Profile, fightId: string): Promise<Result> {
  const fight = await loadFight(fightId);
  if (!fight) return fail("Fight not found.");
  const side = sideOf(fight, user.id);
  if (!side || fight.status !== "active") return fail("You can't claim this fight.");
  if (fight.mode === "house" || fight.mode === "ghost") return fail("Practice fights answer straight away.");
  if (fight.quick) return fail("In a blitz fight the clock plays a turn for them instead.");
  if (fight.simultaneous) {
    const st = await exchangeStatus(fight, user.id);
    if (!st.mine) return fail("Lock in your own turn first.");
    if (st.theirs) return fail("They've locked in. It's playing out.");
  } else if (boardOf(fight).toMove === side) return fail("It's your move. Make it, then wait for them.");
  if (forfeitAvailableAt(fight).getTime() > Date.now()) return fail("They still have time to answer.");

  const done = await finishFight(fight, side, "forfeit", fight.current_round);
  if (done) await drainEvents();
  return done ? { ok: true } : fail("This fight already ended.");
}

export function forfeitAvailableAt(fight: Fight) {
  const seconds = fight.turn_seconds ?? RULES.forfeitHours * 3600;
  return new Date(new Date(fight.last_action_at).getTime() + seconds * 1000);
}

/**
 * End a fight: the last turn's beats (if any), the result and both fighters'
 * stats go to settle_turn() together. What follows from the result runs from
 * the outbox's fight_finished event.
 */
async function finishFight(
  fight: Fight,
  winner: "a" | "b" | null,
  reason: NonNullable<Fight["end_reason"]>,
  round: number,
  rounds: Record<string, unknown>[] = [],
  state: Record<string, unknown> = {},
): Promise<boolean> {
  const db = createAdminClient();
  const { data: people } = await db
    .from("profiles")
    .select("*")
    .in("id", [fight.challenger_id, fight.opponent_id]);
  const pa = people?.find((p) => p.id === fight.challenger_id) as Profile | undefined;
  const pb = people?.find((p) => p.id === fight.opponent_id) as Profile | undefined;
  if (!pa || !pb) return false;

  // Blitz has a rating of its own: it moves blitz_rating, never respect.
  const blitz = fight.quick && fight.mode === "live";
  const { deltaA, deltaB } = blitz ? { deltaA: 0, deltaB: 0 } : respectChange(fight.mode, fight.rated, pa, pb, winner);
  const blitzD = blitz && fight.rated
    ? respectChange("live", true, { ...pa, respect: pa.blitz_rating ?? 1000 }, { ...pb, respect: pb.blitz_rating ?? 1000 }, winner)
    : { deltaA: 0, deltaB: 0 };
  const resultFor = (side: "a" | "b") => (winner === null ? "draw" : winner === side ? "win" : "loss");
  const practice = fight.mode === "house" || fight.mode === "ghost";
  const record = (side: "a" | "b") => {
    const res = resultFor(side);
    return { win: res === "win" ? 1 : 0, loss: res === "loss" ? 1 : 0, draw: res === "draw" ? 1 : 0 };
  };

  const stats: Record<string, unknown>[] = [];
  if (!practice) {
    stats.push({ kind: "fight", user_id: pa.id, respect: deltaA, ...record("a"), bruises: bruisesGained(resultFor("a")), blitz: blitzD.deltaA });
    stats.push({ kind: "fight", user_id: pb.id, respect: deltaB, ...record("b"), bruises: bruisesGained(resultFor("b")), blitz: blitzD.deltaB });
  } else {
    // Practice: the challenger takes respect, but it isn't on their fight record.
    // The Basement is where you get stronger, so a house fight never bruises you:
    // a bruise there (2 per loss, -6 max HP each, against a house fighter who
    // always starts at 140) turned a few losses into a spiral nobody could climb
    // out of (scripts/basement-probe.mts: tier 1 went from 60-100% to 0-10%).
    // Grinding is still capped: only the first house fight per opponent a day is
    // rated. Ghost fights still bruise.
    const practiceBruises = fight.mode === "house" ? 0 : bruisesGained(resultFor("a"));
    stats.push({ kind: "fight", user_id: pa.id, respect: deltaA, win: 0, loss: 0, draw: 0, bruises: practiceBruises });
    if (fight.mode === "ghost") {
      const r = record("b");
      stats.push({ kind: "ghost", user_id: pb.id, respect: deltaB, win: r.win, loss: r.loss });
    }
  }

  // The rack: a house win takes the piece at that tier if nobody holds it yet.
  // settle_turn() claims it itself, in the same transaction as the result
  // (20261211000000_rack_claim.sql), so a failed or lost settle claims nothing
  // and a retry can't mistake its own earlier claim for somebody else's.
  return settle({
    fight_id: fight.id,
    expected_round: round,
    rounds,
    state,
    finish: {
      winner_id: winner === "a" ? pa.id : winner === "b" ? pb.id : null,
      end_reason: reason,
      respect_delta_a: deltaA,
      respect_delta_b: deltaB,
      blitz_delta_a: blitzD.deltaA,
      blitz_delta_b: blitzD.deltaB,
      // the respect each side had going in, for scars like giant slayer
      respect_a: pa.respect,
      respect_b: pb.respect,
      stats,
    },
  });
}

/** Respect change by fight type. Practice fights move a quarter as much. Unrated fights (practice repeats, a pair's 4th+ live fight in a day) move none. */
export function respectChange(mode: FightMode, rated: boolean, pa: Profile, pb: Profile, winner: "a" | "b" | null) {
  const scoreA = winner === "a" ? 1 : winner === "b" ? 0 : 0.5;
  const fullA = eloDelta(pa.respect, pb.respect, scoreA);
  const fullB = eloDelta(pb.respect, pa.respect, (1 - scoreA) as 0 | 0.5 | 1);
  if (!rated) return { deltaA: 0, deltaB: 0 };
  if (mode === "live" || mode === "card") {
    // Farming guard: an established fighter beating a brand-new account only takes a quarter.
    const shrink = (n: number) => Math.round(n / 4);
    if (winner === "a" && isRookie(pb) && !isRookie(pa)) return { deltaA: shrink(fullA), deltaB: fullB };
    if (winner === "b" && isRookie(pa) && !isRookie(pb)) return { deltaA: fullA, deltaB: shrink(fullB) };
    return { deltaA: fullA, deltaB: fullB };
  }
  const quarter = (n: number) => Math.round(n / 4);
  return { deltaA: quarter(fullA), deltaB: mode === "ghost" ? quarter(fullB) : 0 };
}

export const ROOKIE_DAYS = 7;
export const ROOKIE_FIGHTS = 5;
/** A brand-new account: under a week old with fewer than five real fights. */
export function isRookie(p: Pick<Profile, "is_house" | "created_at" | "wins" | "losses" | "draws">, now = Date.now()) {
  if (p.is_house) return false;
  const young = now - new Date(p.created_at).getTime() < ROOKIE_DAYS * 86_400_000;
  return young && p.wins + p.losses + p.draws < ROOKIE_FIGHTS;
}

/** Bruises a profile carries right now, after healing. For display. */
export function bruisesNow(p: Profile) {
  return addBruises(currentBruises(p), 0);
}
