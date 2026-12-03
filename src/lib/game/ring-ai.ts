/**
 * Thinking opponents for the ring: a small game-tree search over whole turns.
 * Used by house fighters, ghosts and the balance sims.
 */
import {
  ACTION_INFO,
  RING,
  distance,
  legalPlans,
  onRopes,
  other,
  outcomeOf,
  playTurn,
  type Action,
  type Board,
  type Edge,
  type Side,
} from "./ring.ts";

/** A style nudges which of several good plans a fighter prefers, without making it play worse. */
export type Style = Partial<Record<Action, number>>;

export interface Brain {
  depth: number; // whole turns to look ahead (1 = only my turn)
  noise: number; // 0..: random wobble added to each plan's score, so a fighter isn't a robot
  style?: Style;
}

const WIN = 10_000;

/** How good the board is for `s`. */
export function evaluate(b: Board, s: Side): number {
  const o = outcomeOf(b);
  if (o.over) return o.winner === null ? 0 : o.winner === s ? WIN - b.turn : -WIN + b.turn;
  const me = b[s], them = b[other(s)];
  let v = (me.hp / me.maxHp - them.hp / them.maxHp) * 100;
  v += (me.stamina - them.stamina) * 1.6;
  if (me.counter) v += 6;
  if (them.counter) v -= 6;
  if (onRopes(them)) v += 3;
  if (onRopes(me)) v -= 3;
  // Standing state only matters to whoever is about to be hit.
  if (b.toMove !== s) {
    if (me.guard) v += 3;
    if (me.open) v -= 5;
  } else {
    if (them.guard) v -= 3;
    if (them.open) v += 5;
  }
  if (them.tied && b.toMove === other(s)) v += 2;
  if (me.tied && b.toMove === s) v -= 2;
  return v;
}

function search(b: Board, depth: number, alpha: number, beta: number, edges: Record<Side, readonly Edge[]>): number {
  const o = outcomeOf(b);
  const s = b.toMove;
  if (o.over || depth === 0) return evaluate(b, s);
  let best = -Infinity;
  for (const plan of legalPlans(b, edges[s], edges[other(s)])) {
    const t = playTurn(b, plan, edges[s], edges[other(s)]);
    const v = t.after.toMove === s && !t.outcome.over ? search(t.after, depth, alpha, beta, edges) : -search(t.after, depth - 1, -beta, -alpha, edges);
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

/** Score every legal plan for the fighter to move. */
export function scorePlans(b: Board, brain: Brain, edges: Record<Side, readonly Edge[]>) {
  const s = b.toMove;
  return legalPlans(b, edges[s], edges[other(s)]).map((plan) => {
    const t = playTurn(b, plan, edges[s], edges[other(s)]);
    const v = t.outcome.over ? evaluate(t.after, s) : -search(t.after, brain.depth - 1, -Infinity, Infinity, edges);
    return { plan, score: v };
  });
}

export function choosePlan(b: Board, brain: Brain, edges: Record<Side, readonly Edge[]> = { a: [], b: [] }, rng: () => number = Math.random): Action[] {
  const scored = scorePlans(b, brain, edges);
  let best = scored[0], bestV = -Infinity;
  for (const x of scored) {
    let v = x.score;
    if (Math.abs(v) < WIN / 2) {
      for (const a of x.plan) v += brain.style?.[a] ?? 0;
      v += (rng() - 0.5) * 2 * brain.noise;
    }
    if (v > bestV) { bestV = v; best = x; }
  }
  return best.plan;
}

/** A fighter who doesn't think at all. */
export function randomPlan(b: Board, edges: Record<Side, readonly Edge[]> = { a: [], b: [] }, rng: () => number = Math.random): Action[] {
  const plans = legalPlans(b, edges[b.toMove], edges[other(b.toMove)]);
  return plans[Math.floor(rng() * plans.length)];
}

/** Fixed habits, for the sims: no reading at all, just a pattern. */
export const SCRIPTS: Record<string, (b: Board) => Action[]> = {
  brawler: (b) => pick(b, [["heavy", "strike"], ["strike", "heavy"], ["advance", "heavy"], ["advance", "strike"], ["heavy"], ["strike", "strike"], ["advance", "advance"], ["advance"], ["rest"]]),
  turtle: (b) => pick(b, [["block"]]),
  jabber: (b) => distance(b) === 1
    ? pick(b, [["retreat", "strike"], ["strike", "strike"], ["block"]])
    : pick(b, [["strike", "strike"], ["advance", "strike"], ["advance"], ["block"]]),
  grappler: (b) => pick(b, [["grapple", "heavy"], ["grapple", "grapple"], ["advance", "grapple"], ["grapple"], ["advance", "advance"], ["advance"], ["rest"]]),
  bully: (b) => pick(b, [["shove", "strike"], ["advance", "shove"], ["heavy", "strike"], ["advance", "advance"], ["advance"], ["rest"]]),
};

function pick(b: Board, prefs: Action[][]): Action[] {
  const legal = legalPlans(b).map((p) => p.join(","));
  for (const p of prefs) if (legal.includes(p.join(","))) return p;
  const fallback = legalPlans(b);
  return fallback.find((p) => p.length === 1 && p[0] === "block") ?? fallback[0];
}

export const usesStamina = (a: Action) => ACTION_INFO[a].cost > 0;
export { RING };
