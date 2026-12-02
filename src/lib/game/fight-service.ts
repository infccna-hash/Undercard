import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Fight, FightMode, Profile } from "@/lib/types";
import { botComboFor, ghostIsReady } from "./opponents";
import { usableSkills } from "./skills";
import { afterDiscovery } from "./cult";
import { drainEvents, emit } from "./outbox";
import { isHourOpen } from "@/lib/cult";
import { currentWeekStart } from "@/lib/week";
import {
  RULES,
  addBruises,
  bruisesGained,
  canAfford,
  edgesFor,
  eloDelta,
  freshFighter,
  healBruises,
  isMove,
  resolveTurn,
  ruleForWeek,
  RULES as R,
  type Combo,
  type FighterState,
  type Move,
  type NamedCombo,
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
export const TURN_SECONDS = { quick: 60, newcomer: 12 * 3600, standard: RULES.forfeitHours * 3600 } as const;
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
  opts: { quick?: boolean } = {},
): Promise<Result & { fightId?: string }> {
  const db = createAdminClient();
  const handle = opponentHandle.trim().toLowerCase().replace(/^@/, "");
  const { data: opponent } = await db.from("profiles").select("*").eq("handle", handle).maybeSingle<Profile>();
  if (!opponent) return fail(`No fighter goes by @${handle}.`);
  if (opponent.id === challenger.id) return fail("You can't call yourself out.");
  if (opponent.is_house) return fail(`${opponent.display_name ?? "House fighters"} only spars in The Basement. Head to the gym to fight them.`);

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
  if (fight.quick && Date.now() - new Date(fight.created_at).getTime() > QUICK_CHALLENGE_MINUTES * 60_000) {
    await db.from("fights").update({ status: "cancelled", finished_at: new Date().toISOString() }).eq("id", fightId).eq("status", "pending");
    return fail("That quick fight went cold. Call them out again.");
  }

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
      rule_key: currentRule(),
      current_round: 1,
      a_hp: a.hp, a_max_hp: a.maxHp, a_stamina: a.stamina,
      b_hp: b.hp, b_max_hp: b.maxHp, b_stamina: b.stamina,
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
 * Lock in this turn's combo: three moves, played beat by beat once both are in.
 * A single move is accepted too and thrown three times (older clients, tests).
 */
export async function submitMove(user: Profile, fightId: string, move: string | string[]): Promise<Result> {
  const combo = (Array.isArray(move) ? move : [move, move, move]) as string[];
  if (combo.length !== R.beatsPerTurn || !combo.every(isMove)) return fail("Build a combo of three moves.");
  const db = createAdminClient();
  const fight = await loadFight(fightId);
  if (!fight) return fail("Fight not found.");
  const side = sideOf(fight, user.id);
  if (!side) return fail("You're not in this fight.");
  if (fight.status !== "active") return fail("This fight isn't live.");
  const practice = fight.mode === "house" || fight.mode === "ghost";
  if (practice && side !== "a") return fail("Your ghost fights this one on its own.");
  const mySkills = edgesFor(side === "a" ? fight.a_skills : fight.b_skills, fight.rule_key);
  // You can overspend on later beats (and stumble), but you have to be able to open.
  if (!canAfford(stateFor(fight, side), combo[0] as Move, mySkills)) return fail("You don't have the stamina to open with that.");

  const { error } = await db.from("fight_moves").insert({
    fight_id: fight.id,
    round: fight.current_round,
    fighter_id: user.id,
    move: combo[0],
    beats: combo,
  });
  if (error?.code === UNIQUE_VIOLATION) return fail("You've already locked in this turn.");
  if (error) return fail("Couldn't lock in your combo. Try again.");

  await db.from("fights").update({ last_action_at: new Date().toISOString() }).eq("id", fight.id);

  if (practice) {
    // The house fighter or ghost answers at once, so the turn resolves in this request.
    const { data: opp } = await db.from("profiles").select("*").eq("id", fight.opponent_id).single<Profile>();
    if (opp) {
      const answer = await botComboFor(fight, opp, stateFor(fight, "b"));
      await db.from("fight_moves").insert({ fight_id: fight.id, round: fight.current_round, fighter_id: opp.id, move: answer[0], beats: answer });
    }
  }
  await resolveIfReady(fight.id);
  return { ok: true };
}

/**
 * Start a practice fight: against a house fighter, or against a real player's ghost.
 * It starts at once (no accept), and only the first one per opponent per 24 hours is rated.
 */
export async function startPracticeFight(
  user: Profile,
  opponentHandle: string,
  mode: "house" | "ghost",
): Promise<Result & { fightId?: string }> {
  const db = createAdminClient();
  const handle = opponentHandle.trim().toLowerCase().replace(/^@/, "");
  const { data: opponent } = await db.from("profiles").select("*").eq("handle", handle).maybeSingle<Profile>();
  if (!opponent) return fail(`No fighter goes by @${handle}.`);
  if (opponent.id === user.id) return fail("You can't fight your own ghost. Yet.");
  if (mode === "house" && !opponent.is_house) return fail("That's a real fighter. Call them out, or fight their ghost.");
  if (mode === "house" && opponent.house_hidden && !isHourOpen()) return fail("The door is closed. It isn't the Hour.");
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
      mode,
      a_skills: skA,
      b_skills: skB,
      rule_key: currentRule(),
      rated: !recentRated?.length,
      status: "active",
      current_round: 1,
      a_hp: a.hp, a_max_hp: a.maxHp, a_stamina: a.stamina,
      b_hp: b.hp, b_max_hp: b.maxHp, b_stamina: b.stamina,
      accepted_at: now,
      last_action_at: now,
    })
    .select("id")
    .single();
  if (error?.code === UNIQUE_VIOLATION) return startPracticeFight(user, opponentHandle, mode);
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

/** If both combos for the current turn are in, play the turn. Safe to call repeatedly. */
export async function resolveIfReady(fightId: string) {
  const db = createAdminClient();
  const fight = await loadFight(fightId);
  if (!fight || fight.status !== "active") return;

  const turn = fight.current_round;
  const { data: moves } = await db
    .from("fight_moves")
    .select("fighter_id, move, beats")
    .eq("fight_id", fight.id)
    .eq("round", turn);
  const comboOf = (id: string) => {
    const m = moves?.find((x) => x.fighter_id === id);
    if (!m) return null;
    return ((m.beats as string[] | null) ?? [m.move, m.move, m.move]) as Combo;
  };
  const comboA = comboOf(fight.challenger_id);
  const comboB = comboOf(fight.opponent_id);
  if (!comboA || !comboB) return;

  const beatsBefore = (turn - 1) * R.beatsPerTurn;
  const t = resolveTurn(
    stateFor(fight, "a"),
    stateFor(fight, "b"),
    comboA,
    comboB,
    edgesFor(fight.a_skills, fight.rule_key),
    edgesFor(fight.b_skills, fight.rule_key),
    { counterA: fight.a_counter, counterB: fight.b_counter },
    beatsBefore,
  );

  const rounds = t.beats.map((b) => ({
    round: beatsBefore + b.beat,
    turn,
    beat: b.beat,
    move_a: b.moveA,
    move_b: b.moveB,
    damage_to_a: b.damageToA,
    damage_to_b: b.damageToB,
    bonus_a: b.bonusToA,
    bonus_b: b.bonusToB,
    tags: b.tags,
    exchange: b.exchange,
    narration: b.narration,
    a_hp: b.after.a.hp,
    b_hp: b.after.b.hp,
    a_stamina: b.after.a.stamina,
    b_stamina: b.after.b.stamina,
  }));
  const state = {
    a_hp: t.after.a.hp, a_stamina: t.after.a.stamina,
    b_hp: t.after.b.hp, b_stamina: t.after.b.stamina,
    a_counter: t.carry.counterA, b_counter: t.carry.counterB,
  };

  const outcome = t.outcome.over || turn >= R.maxTurns ? t.outcome : { over: false as const };
  const settled = outcome.over
    ? await finishFight(fight, outcome.winner, outcome.reason, turn, rounds, state)
    : await settle({ fight_id: fight.id, expected_round: turn, rounds, state, next_round: turn + 1 });
  if (!settled) return; // another request played this turn first, or it failed and can be retried

  await recordDiscoveries(fight, t.landed);
  await drainEvents();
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
async function recordDiscoveries(fight: Fight, landed: { a: NamedCombo | null; b: NamedCombo | null }) {
  const db = createAdminClient();
  const found: [string, NamedCombo][] = [];
  if (landed.a) found.push([fight.challenger_id, landed.a]);
  if (landed.b && fight.mode !== "house" && fight.mode !== "ghost") found.push([fight.opponent_id, landed.b]);
  for (const [userId, combo] of found) {
    const { error } = await db.from("combo_discoveries").insert({ user_id: userId, combo, fight_id: fight.id });
    if (error) continue; // already known
    try {
      await afterDiscovery(userId, combo, fight.id);
    } catch (e) {
      console.error("afterDiscovery failed", e);
    }
  }
}

/** A fighter who has locked in can claim the win if the other side goes silent. */
export async function claimForfeit(user: Profile, fightId: string): Promise<Result> {
  const db = createAdminClient();
  const fight = await loadFight(fightId);
  if (!fight) return fail("Fight not found.");
  const side = sideOf(fight, user.id);
  if (!side || fight.status !== "active") return fail("You can't claim this fight.");
  if (fight.mode === "house" || fight.mode === "ghost") return fail("Practice fights answer straight away.");

  const { data: moves } = await db
    .from("fight_moves")
    .select("fighter_id")
    .eq("fight_id", fight.id)
    .eq("round", fight.current_round);
  const iMoved = moves?.some((m) => m.fighter_id === user.id);
  const theyMoved = moves?.some((m) => m.fighter_id !== user.id);
  if (!iMoved || theyMoved) return fail("Lock in your move first, then wait for them.");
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

  const { deltaA, deltaB } = respectChange(fight.mode, fight.rated, pa, pb, winner);
  const resultFor = (side: "a" | "b") => (winner === null ? "draw" : winner === side ? "win" : "loss");
  const practice = fight.mode === "house" || fight.mode === "ghost";
  const record = (side: "a" | "b") => {
    const res = resultFor(side);
    return { win: res === "win" ? 1 : 0, loss: res === "loss" ? 1 : 0, draw: res === "draw" ? 1 : 0 };
  };

  const stats: Record<string, unknown>[] = [];
  if (!practice) {
    stats.push({ kind: "fight", user_id: pa.id, respect: deltaA, ...record("a"), bruises: bruisesGained(resultFor("a")) });
    stats.push({ kind: "fight", user_id: pb.id, respect: deltaB, ...record("b"), bruises: bruisesGained(resultFor("b")) });
  } else {
    // Practice: the challenger takes respect and bruises, but it isn't on their fight record.
    stats.push({ kind: "fight", user_id: pa.id, respect: deltaA, win: 0, loss: 0, draw: 0, bruises: bruisesGained(resultFor("a")) });
    if (fight.mode === "ghost") {
      const r = record("b");
      stats.push({ kind: "ghost", user_id: pb.id, respect: deltaB, win: r.win, loss: r.loss });
    }
  }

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
      // the respect each side had going in, for scars like giant slayer
      respect_a: pa.respect,
      respect_b: pb.respect,
      stats,
    },
  });
}

/** Respect change by fight type. Practice fights move a quarter as much, and only when rated. */
export function respectChange(mode: FightMode, rated: boolean, pa: Profile, pb: Profile, winner: "a" | "b" | null) {
  const scoreA = winner === "a" ? 1 : winner === "b" ? 0 : 0.5;
  const fullA = eloDelta(pa.respect, pb.respect, scoreA);
  const fullB = eloDelta(pb.respect, pa.respect, (1 - scoreA) as 0 | 0.5 | 1);
  if (mode === "live" || mode === "card") return { deltaA: fullA, deltaB: fullB };
  if (!rated) return { deltaA: 0, deltaB: 0 };
  const quarter = (n: number) => Math.round(n / 4);
  return { deltaA: quarter(fullA), deltaB: mode === "ghost" ? quarter(fullB) : 0 };
}

/** Bruises a profile carries right now, after healing. For display. */
export function bruisesNow(p: Profile) {
  return addBruises(currentBruises(p), 0);
}
