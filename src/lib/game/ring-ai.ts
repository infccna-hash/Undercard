/**
 * Thinking opponents for the ring: a small game-tree search over whole turns.
 * Used by house fighters, ghosts and the balance sims.
 */
import {
  ACTION_INFO,
  BLEED,
  RING,
  distance,
  legalPlans,
  turnResults,
  onRopes,
  other,
  outcomeOf,
  playTurn,
  TRAPPABLE,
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
  // Health counts the bleed still to come: a cut is health already lost unless
  // they cover up (covering up zeroes the bleed in applyAction, so it shows up
  // here through the state, not as a separate bonus). A bleed can't knock
  // anyone out, so it never takes effective health below 1.
  const effHp = (x: typeof me) => Math.max(Math.min(x.hp, 1), x.hp - x.bleed * BLEED.damage);
  let v = (effHp(me) / me.maxHp - effHp(them) / them.maxHp) * 100;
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
  v += (me.momentum - them.momentum) * 2.5;
  // Blinded: the next turn has one action instead of two, a lost attack, worth
  // what a ready counter (a free one) is worth. Only before the blinded turn.
  if (them.blind) v += 6;
  if (me.blind) v -= 6;
  if (me.trap) v += 2;
  if (!me.trapUsed) v += 1;
  if (!them.trapUsed) v -= 1;
  if (!me.sandUsed) v += 1; // sand still in the pocket, as a trap not yet set
  if (!them.sandUsed) v -= 1;
  return v;
}

function search(b: Board, depth: number, alpha: number, beta: number, edges: Record<Side, readonly Edge[]>): number {
  const o = outcomeOf(b);
  const s = b.toMove;
  if (o.over || depth === 0) return evaluate(b, s);
  const kids = turnResults(b, edges[s], edges[other(s)]);
  // Try the most promising positions first so alpha-beta can cut the rest.
  if (depth > 1) kids.sort((x, y) => evaluate(y.after, s) - evaluate(x.after, s));
  let best = -Infinity;
  for (const k of kids) {
    const v = outcomeOf(k.after).over ? evaluate(k.after, s) : -search(k.after, depth - 1, -beta, -alpha, edges);
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

/**
 * Score every distinct plan for the fighter to move. Plans that can't come
 * within `margin` of the best one only get an upper bound (they'd never be
 * picked anyway), which lets the search skip most of the work.
 */
export function scorePlans(b: Board, brain: Brain, edges: Record<Side, readonly Edge[]>, margin = Infinity) {
  const s = b.toMove;
  const kids = turnResults(b, edges[s], edges[other(s)]);
  kids.sort((x, y) => evaluate(y.after, s) - evaluate(x.after, s));
  let best = -Infinity;
  return kids.map(({ plan, after }) => {
    const floor = Number.isFinite(margin) && best > -Infinity ? best - margin : -Infinity;
    const v = outcomeOf(after).over ? evaluate(after, s) : -search(after, brain.depth - 1, -Infinity, -floor, edges);
    if (v > best) best = v;
    return { plan, score: v };
  });
}

export function choosePlan(b: Board, brain: Brain, edges: Record<Side, readonly Edge[]> = { a: [], b: [] }, rng: () => number = Math.random): Action[] {
  const styleMax = Math.max(0, ...Object.values(brain.style ?? {}).map((x) => Math.abs(x ?? 0))) * 4;
  const scored = scorePlans(b, brain, edges, brain.noise * 2 + styleMax + 1);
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

/** Exactly how good one plan is for the fighter to move, looking `depth` turns ahead in all. */
export function planValue(b: Board, plan: readonly Action[], depth: number, edges: Record<Side, readonly Edge[]>): number {
  const s = b.toMove;
  const t = playTurn(b, plan, edges[s], edges[other(s)]);
  return t.outcome.over ? evaluate(t.after, s) : -search(t.after, depth - 1, -Infinity, Infinity, edges);
}

/** The value of the best plan, and that plan. Fast: other plans only get bounds. */
export function bestPlan(b: Board, depth: number, edges: Record<Side, readonly Edge[]>) {
  const scored = scorePlans(b, { depth, noise: 0 }, edges, 0.0001);
  return scored.reduce((x, y) => (y.score > x.score ? y : x));
}

export const isWinScore = (v: number) => v > WIN / 2;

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

/**
 * Where to set the one trap, if anywhere: on the first action of the reply
 * the other fighter would most like to make from here, when that reply would
 * hurt. `after` is the board once my turn is over (their move).
 */
export function pickTrap(after: Board, edges: Record<Side, readonly Edge[]>, me: Side): Action | null {
  if (after[me].trapUsed || outcomeOf(after).over) return null;
  const them = other(me);
  let best: { plan: Action[]; hurt: number } | null = null;
  for (const k of turnResults(after, edges[them], edges[me])) {
    const hurt = after[me].hp - k.after[me].hp;
    if (!best || hurt > best.hurt) best = { plan: k.plan, hurt };
  }
  if (!best || best.hurt < 15) return null;
  const first = best.plan.find((a) => a !== "surge")!;
  return TRAPPABLE.includes(first) ? first : null;
}
