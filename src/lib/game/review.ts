/**
 * Post-fight review: the engine replays each of your turns from the position
 * you faced, finds its best plan and grades yours by how much it gave away.
 * Pure: give it the turns, get the verdicts. Traps are left out (the engine
 * plays as if nobody set one), and a turn that walked into a trap isn't graded.
 */
import { ACTION_INFO, type Action, type Board, type Edge, type Side } from "./ring.ts";
import { bestPlan, isWinScore, planValue } from "./ring-ai.ts";

export type Grade = "best" | "good" | "inaccuracy" | "mistake" | "blunder" | "missed_win" | "trapped";

export interface TurnReview {
  turn: number;
  played: Action[];
  best: Action[];
  loss: number; // how much worse than the best plan, in the engine's points (about 1 point = 1% of health)
  grade: Grade;
}

export interface FightReview {
  side: Side;
  accuracy: number; // 0..100
  turns: TurnReview[];
  counts: Record<Grade, number>;
  depth: number;
}

export interface PlayedTurn {
  turn: number;
  mover: Side;
  before: Board;
  plan: Action[];
  trapped?: boolean;
}

export const REVIEW_DEPTH = 3;

export function grade(loss: number, bestWins: boolean, playedWins: boolean): Grade {
  if (bestWins && !playedWins) return "missed_win";
  if (loss <= 2) return "best";
  if (loss <= 6) return "good";
  if (loss <= 15) return "inaccuracy";
  if (loss <= 35) return "mistake";
  return "blunder";
}

export function reviewTurns(turns: PlayedTurn[], side: Side, edges: Record<Side, readonly Edge[]>, depth = REVIEW_DEPTH): FightReview {
  const out: TurnReview[] = [];
  for (const t of turns) {
    if (t.mover !== side || !t.plan.length) continue;
    if (t.trapped) {
      out.push({ turn: t.turn, played: t.plan, best: t.plan, loss: 0, grade: "trapped" });
      continue;
    }
    const best = bestPlan(t.before, depth, edges);
    let played: number;
    try {
      played = planValue(t.before, t.plan, depth, edges);
    } catch {
      continue; // a plan the rules no longer allow (an older fight): skip it
    }
    const loss = Math.max(0, Math.round(best.score - played));
    const g = grade(isWinScore(best.score) ? Math.min(loss, 999) : loss, isWinScore(best.score), isWinScore(played));
    out.push({ turn: t.turn, played: t.plan, best: best.plan, loss: isWinScore(best.score) || isWinScore(-played) ? Math.min(loss, 100) : loss, grade: g });
  }
  const counts = { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, trapped: 0 } as Record<Grade, number>;
  for (const r of out) counts[r.grade]++;
  const graded = out.filter((r) => r.grade !== "trapped");
  const accuracy = graded.length ? Math.round(graded.reduce((s, r) => s + Math.max(0, 100 - Math.min(r.loss, 100) * 1.5), 0) / graded.length) : 100;
  return { side, accuracy, turns: out, counts, depth };
}

export const planLabel = (p: readonly Action[]) => p.map((a) => ACTION_INFO[a].label).join(" + ");
