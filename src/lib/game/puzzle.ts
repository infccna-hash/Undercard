/**
 * The daily puzzle: a position where the fighter to move can force a
 * knockout by their second turn, whatever the other fighter does. Found by
 * playing seeded practice fights and asking the engine at each position.
 * Pure and deterministic for a given seed.
 */
import { newBoard, outcomeOf, playTurn, turnResults, type Action, type Board, type Side } from "./ring.ts";
import { choosePlan, isWinScore, planValue, scorePlans } from "./ring-ai.ts";
import { seededRng } from "./bots.ts";

export interface Puzzle {
  board: Board; // side to move is the solver
  side: Side;
  solution: Action[]; // one first turn that forces it (others may too)
  seed: string;
}

const NO_EDGES = { a: [], b: [] } as const;

/** True if `plan` from `b` forces a knockout by the mover's next turn. */
export function forcesWin(b: Board, plan: readonly Action[]): boolean {
  const me = b.toMove;
  const t = playTurn(b, plan);
  if (t.outcome.over) return t.outcome.winner === me && t.outcome.reason === "knockout";
  // Every reply they have must leave me a knockout next turn.
  for (const r of turnResults(t.after)) {
    if (outcomeOf(r.after).over) return false;
    const finish = turnResults(r.after).some((k) => {
      const o = outcomeOf(k.after);
      return o.over && o.winner === me && o.reason === "knockout";
    });
    if (!finish) return false;
  }
  return true;
}

/** The reply that holds out best against a forced line: the one the engine likes most for them. */
export function bestDefence(after: Board): { plan: Action[]; after: Board } {
  const s = after.toMove;
  let best: { plan: Action[]; after: Board; v: number } | null = null;
  for (const r of turnResults(after)) {
    const v = outcomeOf(r.after).over ? -Infinity : -planValueAfter(r.after, s);
    if (!best || v > best.v) best = { ...r, v };
  }
  return best!;
}

function planValueAfter(b: Board, defender: Side) {
  // How good b is for the attacker to move, one turn deep.
  const scored = scorePlans(b, { depth: 1, noise: 0 }, NO_EDGES);
  const top = scored.reduce((x, y) => (y.score > x.score ? y : x));
  return defender === b.toMove ? -top.score : top.score;
}

/**
 * Find a puzzle for a seed (a day). Tries seeded fights between imperfect
 * thinkers until a position appears with a forced knockout in two turns but
 * none in one. Gives up after `budget` positions and returns null.
 */
export function makePuzzle(seed: string, budget = 400): Puzzle | null {
  const rng = seededRng(`puzzle:${seed}`);
  let checked = 0;
  for (let game = 0; game < 40 && checked < budget; game++) {
    const hp = 60 + Math.floor(rng() * 5) * 10;
    let b = newBoard(hp, hp);
    for (let ply = 0; ply < 18 && !outcomeOf(b).over && checked < budget; ply++) {
      if (b.turn >= 5 && b.turn <= 14) {
        checked++;
        const kids = turnResults(b);
        const winsNow = kids.some((k) => { const o = outcomeOf(k.after); return o.over && o.winner === b.toMove; });
        if (!winsNow) {
          const scored = scorePlans(b, { depth: 3, noise: 0 }, NO_EDGES, 0.0001);
          const top = scored.reduce((x, y) => (y.score > x.score ? y : x));
          if (isWinScore(top.score) && forcesWin(b, top.plan)) {
            // Not too easy: most first moves must fail.
            const winners = kids.filter((k) => forcesWin(b, k.plan)).length;
            if (winners <= Math.max(2, kids.length / 6)) return { board: b, side: b.toMove, solution: top.plan, seed };
          }
        }
      }
      const plan = choosePlan(b, { depth: 1, noise: 14 }, NO_EDGES, rng);
      b = playTurn(b, plan).after;
    }
  }
  return null;
}

export { planValue };
