import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Fight, FightRound, Profile } from "@/lib/types";
import { GHOST_MIN_SAMPLES, buildGhostModel, ghostPlan, housePlan, isHouseStyle, seededRng, type GhostModel, type GhostSample } from "./bots";
import { edgesFor, isMove, type Action, type Board } from "./engine";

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
    .select("fight_id, round, turn, actor, move_a, move_b")
    .in("fight_id", fights.map((f) => f.id))
    .order("round", { ascending: true });
  const rounds = (roundsData ?? []) as RoundRow[];

  return buildGhostModel(samplesFromRounds(userId, fights, rounds));
}

type RoundRow = Pick<FightRound, "fight_id" | "round" | "move_a" | "move_b"> & { turn?: number | null; actor?: "a" | "b" | null };

/**
 * Turns logged actions into the decisions one player made: what they did, and
 * what the other fighter had done just before. Rows from before the ring
 * (no actor) were simultaneous exchanges and are read the old way.
 */
export function samplesFromRounds(userId: string, fights: Pick<Fight, "id" | "challenger_id">[], rounds: RoundRow[]): GhostSample[] {
  const sideOf = new Map(fights.map((f) => [f.id, f.challenger_id === userId ? "a" : "b"] as const));
  const byFight = new Map<string, RoundRow[]>();
  for (const r of rounds) if (sideOf.has(r.fight_id)) byFight.set(r.fight_id, [...(byFight.get(r.fight_id) ?? []), r]);

  const samples: GhostSample[] = [];
  for (const [fightId, rs] of byFight) {
    const side = sideOf.get(fightId)!;
    rs.sort((x, y) => x.round - y.round);
    let prevOwn: Action | undefined, prevOpp: Action | undefined;
    let myTurns = 0, lastTurn = -1;
    for (const r of rs) {
      if (r.actor) {
        const action = (r.actor === "a" ? r.move_a : r.move_b) as string;
        if (!isMove(action)) continue;
        if (r.actor === side) {
          if (r.turn !== lastTurn) { myTurns++; lastTurn = r.turn ?? -1; }
          samples.push({ move: action, round: myTurns, prevOwn, prevOpp });
          prevOwn = action;
        } else prevOpp = action;
      } else {
        const own = side === "a" ? r.move_a : r.move_b;
        const opp = side === "a" ? r.move_b : r.move_a;
        if (isMove(own)) samples.push({ move: own, round: r.round, prevOwn, prevOpp });
        prevOwn = isMove(own) ? own : undefined;
        prevOpp = isMove(opp) ? opp : undefined;
      }
    }
  }
  return samples;
}

export async function ghostIsReady(userId: string) {
  const model = await loadGhostModel(userId);
  return { ready: model.samples >= GHOST_MIN_SAMPLES, model };
}

/** What side B does this turn in a house or ghost fight. Deterministic per fight and turn. */
export async function botPlanFor(fight: Fight, opponent: Profile, board: Board): Promise<Action[]> {
  const edges = { a: edgesFor(fight.a_skills, fight.rule_key), b: edgesFor(fight.b_skills, fight.rule_key) };
  const rng = seededRng(`${fight.id}:${fight.current_round}`);
  if (fight.mode === "ghost") {
    const db = createAdminClient();
    const { data } = await db
      .from("fight_rounds")
      .select("move_a")
      .eq("fight_id", fight.id)
      .eq("actor", "a")
      .order("round", { ascending: false })
      .limit(1);
    const last = data?.[0]?.move_a;
    const model = await loadGhostModel(opponent.id);
    return ghostPlan(model, board, edges, isMove(last) ? last : undefined, rng);
  }
  return housePlan(isHouseStyle(opponent.house_style) ? opponent.house_style : "random", board, edges, rng);
}
