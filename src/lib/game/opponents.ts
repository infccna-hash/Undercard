import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Fight, FightRound, Profile } from "@/lib/types";
import {
  GHOST_MIN_SAMPLES,
  buildGhostModel,
  ghostMove,
  houseMove,
  isHouseStyle,
  seededRng,
  keeperMove,
  type GhostModel,
  type GhostSample,
} from "./bots";
import { RULES, moveCost, type Combo, type FighterState, type Move } from "./engine";

/**
 * Builds a player's ghost from the rounds they actually played: live fights,
 * fight-card fights, and practice fights they started. Rounds their own ghost
 * played are excluded, so a ghost never learns from itself.
 */
export async function loadGhostModel(userId: string, maxFights = 40): Promise<GhostModel> {
  const db = createAdminClient();
  const { data: fightsData } = await db
    .from("fights")
    .select("id, challenger_id, opponent_id, mode, finished_at")
    .or(`challenger_id.eq.${userId},opponent_id.eq.${userId}`)
    .order("last_action_at", { ascending: false })
    .limit(maxFights * 2);
  const fights = ((fightsData ?? []) as Pick<Fight, "id" | "challenger_id" | "opponent_id" | "mode">[])
    .filter((f) => !(f.mode === "ghost" && f.opponent_id === userId))
    .filter((f) => !(f.mode === "house" && f.opponent_id === userId))
    .slice(0, maxFights);
  if (!fights.length) return buildGhostModel([]);

  const { data: roundsData } = await db
    .from("fight_rounds")
    .select("fight_id, round, move_a, move_b")
    .in("fight_id", fights.map((f) => f.id))
    .order("round", { ascending: true });
  const rounds = (roundsData ?? []) as Pick<FightRound, "fight_id" | "round" | "move_a" | "move_b">[];

  return buildGhostModel(samplesFromRounds(userId, fights, rounds));
}

/** Turns rounds into the decisions one player made: what they threw, and what had just happened. */
export function samplesFromRounds(
  userId: string,
  fights: Pick<Fight, "id" | "challenger_id">[],
  rounds: Pick<FightRound, "fight_id" | "round" | "move_a" | "move_b">[],
): GhostSample[] {
  const sideOf = new Map(fights.map((f) => [f.id, f.challenger_id === userId ? "a" : "b"] as const));
  const byFight = new Map<string, typeof rounds>();
  for (const r of rounds) if (sideOf.has(r.fight_id)) byFight.set(r.fight_id, [...(byFight.get(r.fight_id) ?? []), r]);

  const samples: GhostSample[] = [];
  for (const [fightId, rs] of byFight) {
    const side = sideOf.get(fightId)!;
    rs.sort((x, y) => x.round - y.round);
    for (let i = 0; i < rs.length; i++) {
      const own = side === "a" ? rs[i].move_a : rs[i].move_b;
      if (own === "stumble") continue;
      const prevOwn = i > 0 ? (side === "a" ? rs[i - 1].move_a : rs[i - 1].move_b) : undefined;
      const prevOpp = i > 0 ? (side === "a" ? rs[i - 1].move_b : rs[i - 1].move_a) : undefined;
      samples.push({
        move: own,
        round: rs[i].round,
        prevOwn: prevOwn && prevOwn !== "stumble" ? prevOwn : undefined,
        prevOpp: prevOpp && prevOpp !== "stumble" ? prevOpp : undefined,
      });
    }
  }
  return samples;
}


export async function ghostIsReady(userId: string) {
  const model = await loadGhostModel(userId);
  return { ready: model.samples >= GHOST_MIN_SAMPLES, model };
}

/** The move side B plays this round in a house or ghost fight. Deterministic per fight and round. */
export async function botMoveFor(fight: Fight, opponent: Profile, bState: FighterState): Promise<Move> {
  const db = createAdminClient();
  const { data } = await db
    .from("fight_rounds")
    .select("round, move_a, move_b")
    .eq("fight_id", fight.id)
    .order("round", { ascending: true });
  const rounds = (data ?? []) as Pick<FightRound, "round" | "move_a" | "move_b">[];
  const view = {
    me: bState,
    opp: bState, // opponent's state isn't used by any style
    myMoves: rounds.map((r) => r.move_b),
    oppMoves: rounds.map((r) => r.move_a),
  };
  const rng = seededRng(`${fight.id}:${fight.current_round}`);
  if (fight.mode === "house") {
    return houseMove(isHouseStyle(opponent.house_style) ? opponent.house_style : "random", view, rng);
  }
  const model = await loadGhostModel(opponent.id);
  return ghostMove(model, view, rng);
}

/**
 * The three-move combo side B throws this turn in a house or ghost fight. Each
 * beat is chosen as if the earlier beats of this turn had already been played,
 * with stamina projected as it drains, so bots don't plan moves they can't afford.
 */
export async function botComboFor(fight: Fight, opponent: Profile, bState: FighterState): Promise<Combo> {
  const db = createAdminClient();
  const { data } = await db
    .from("fight_rounds")
    .select("round, move_a, move_b")
    .eq("fight_id", fight.id)
    .order("round", { ascending: true });
  const rounds = (data ?? []) as Pick<FightRound, "round" | "move_a" | "move_b">[];
  const myMoves: (Move | "stumble")[] = rounds.map((r) => r.move_b);
  const oppMoves: (Move | "stumble")[] = rounds.map((r) => r.move_a);
  const model = fight.mode === "ghost" ? await loadGhostModel(opponent.id) : null;
  const style = isHouseStyle(opponent.house_style) ? opponent.house_style : "random";

  let stamina = bState.stamina;
  const combo: Move[] = [];
  for (let i = 0; i < RULES.beatsPerTurn; i++) {
    const rng = seededRng(`${fight.id}:${fight.current_round}:${i}`);
    const view = { me: { ...bState, stamina }, opp: bState, myMoves, oppMoves };
    const m = model
      ? ghostMove(model, view, rng)
      : style === "keeper"
        ? keeperMove(view, i, rng, RULES.beatsPerTurn)
        : houseMove(style, view, rng);
    combo.push(m);
    myMoves.push(m);
    stamina = Math.min(RULES.maxStamina, stamina - Math.min(stamina, moveCost(m)) + RULES.staminaRegen);
  }
  return combo as Combo;
}
