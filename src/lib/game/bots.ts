/**
 * Opponents who aren't at the keyboard.
 *
 *   house fighters: nine sparring partners. Each one is a thinker (ring-ai.ts)
 *   with a depth, a bit of wobble and a habit you can learn and exploit.
 *   ghosts: a thinker that leans towards a real player's habits, learned from
 *   the actions they actually took.
 *
 * Pure and deterministic given an rng, so it's testable (bots.test.ts).
 */
import { ACTIONS, ACTION_INFO, type Action, type Board, type Edge, type Side, type Style as Style_ } from "./ring.ts";
import { choosePlan, type Brain, type Style } from "./ring-ai.ts";

export type Rng = () => number;

export const HOUSE_STYLES = ["random", "wall", "haymaker", "liar", "clinch", "mirror", "counter", "adaptive", "keeper"] as const;
export type HouseStyle = (typeof HOUSE_STYLES)[number];

export function isHouseStyle(s: unknown): s is HouseStyle {
  return typeof s === "string" && (HOUSE_STYLES as readonly string[]).includes(s);
}

/** How each house fighter thinks. Earlier rungs of the ladder think less and wobble more. */
export const HOUSE_BRAINS: Record<HouseStyle, Brain> = {
  random: { depth: 1, noise: 30 },
  wall: { depth: 1, noise: 8, style: { block: 14 } },
  haymaker: { depth: 1, noise: 6, style: { heavy: 16, advance: 3 } },
  liar: { depth: 1, noise: 6, style: { feint: 9, retreat: 5 } },
  clinch: { depth: 1, noise: 5, style: { grapple: 10, shove: 6, advance: 3 } },
  mirror: { depth: 1, noise: 3 },
  counter: { depth: 3, noise: 7, style: { block: 4 } },
  adaptive: { depth: 3, noise: 3 },
  keeper: { depth: 3, noise: 0.5 },
};

/** The fighting style each house fighter brings. Coin Flip and Mirror Man fight without one. */
export const HOUSE_FIGHTING_STYLE: Partial<Record<HouseStyle, Style_>> = {
  haymaker: "brawler",
  clinch: "wrestler",
  liar: "outfighter",
  counter: "counterpuncher",
  wall: "counterpuncher",
  adaptive: "outfighter",
  keeper: "counterpuncher",
};

export function houseStyleOf(p: { house_style?: string | null }): Style_ | null {
  return isHouseStyle(p.house_style) ? (HOUSE_FIGHTING_STYLE[p.house_style] ?? null) : null;
}

/**
 * The Basement campaign: every house fighter at three difficulties, plus the
 * championship. One star is the fighter as they've always been; two stars
 * look three turns ahead with their habit; three stars barely wobble; the
 * championship doesn't wobble at all.
 */
export const MAX_TIER = 3;
export const CHAMPION_TIER = 4;
export function houseBrain(style: HouseStyle, tier = 1): Brain {
  const base = HOUSE_BRAINS[style];
  if (tier <= 1) return base;
  if (tier === 2) return { ...base, depth: 3, noise: Math.max(base.noise, 3) };
  if (tier === 3) return { ...base, depth: 3, noise: Math.min(base.noise, 1) };
  return { depth: 3, noise: 0 };
}

export function housePlan(style: HouseStyle, b: Board, edges: Record<Side, readonly Edge[]>, rng: Rng, tier = 1): Action[] {
  return choosePlan(b, houseBrain(style, tier), edges, rng);
}

// ---------------------------------------------------------------------------
// Ghosts
// ---------------------------------------------------------------------------

/** One action a real player took, and what the other fighter had done just before. */
export interface GhostSample {
  move: Action;
  round: number; // 1 for the first turn of a fight
  prevOwn?: Action;
  prevOpp?: Action;
}

type Counts = Record<Action, number>;
const zero = (): Counts => Object.fromEntries(ACTIONS.map((a) => [a, 0])) as Counts;
const isAction = (v: unknown): v is Action => typeof v === "string" && (ACTIONS as readonly string[]).includes(v);

export interface GhostModel {
  samples: number;
  overall: Counts;
  opener: Counts;
  afterOpp: Record<Action, Counts>;
  afterOwn: Record<Action, Counts>;
}

/** A ghost needs this many recorded actions before others can fight it. */
export const GHOST_MIN_SAMPLES = 8;

export function buildGhostModel(samples: GhostSample[]): GhostModel {
  const model: GhostModel = {
    samples: 0,
    overall: zero(),
    opener: zero(),
    afterOpp: Object.fromEntries(ACTIONS.map((a) => [a, zero()])) as Record<Action, Counts>,
    afterOwn: Object.fromEntries(ACTIONS.map((a) => [a, zero()])) as Record<Action, Counts>,
  };
  for (const s of samples) {
    if (!isAction(s.move)) continue;
    model.samples++;
    model.overall[s.move]++;
    if (s.round === 1) model.opener[s.move]++;
    if (s.prevOpp && isAction(s.prevOpp)) model.afterOpp[s.prevOpp][s.move]++;
    if (s.prevOwn && isAction(s.prevOwn)) model.afterOwn[s.prevOwn][s.move]++;
  }
  return model;
}

const sum = (c: Counts) => ACTIONS.reduce((s, m) => s + c[m], 0);

/**
 * A ghost's habits as a style: actions the player takes more than an even
 * share get a nudge, the ones they avoid get pushed down. What the opponent
 * just did and the opening turn sharpen it when there's evidence.
 */
export function ghostStyle(model: GhostModel, lastOpp: Action | undefined, opening: boolean): Style {
  const blend: Record<Action, number> = zero();
  const add = (c: Counts, weight: number) => {
    const n = sum(c);
    if (!n) return;
    const trust = weight * (n / (n + 4)); // little evidence, little influence
    for (const a of ACTIONS) blend[a] += trust * (c[a] / n);
  };
  add(model.overall, 1);
  if (opening) add(model.opener, 1);
  if (lastOpp) add(model.afterOpp[lastOpp], 0.8);
  const even = 1 / ACTIONS.length;
  const total = ACTIONS.reduce((s, a) => s + blend[a], 0) || 1;
  const style: Style = {};
  for (const a of ACTIONS) style[a] = Math.max(-6, Math.min(10, (blend[a] / total - even) * 40));
  return style;
}

export function ghostPlan(model: GhostModel, b: Board, edges: Record<Side, readonly Edge[]>, lastOpp: Action | undefined, rng: Rng): Action[] {
  return choosePlan(b, { depth: 1, noise: 4, style: ghostStyle(model, lastOpp, b.turn <= 2) }, edges, rng);
}

const lc = (a: Action) => ACTION_INFO[a].label.toLowerCase();

/** Plain-language tells for a ghost, strongest first. Used on profiles and in fights. */
export function ghostTells(model: GhostModel): string[] {
  const tells: { text: string; strength: number }[] = [];
  const n = sum(model.overall);
  if (n) {
    const fav = ACTIONS.reduce((a, b) => (model.overall[a] >= model.overall[b] ? a : b));
    const share = model.overall[fav] / n;
    tells.push({ text: `Favourite move: ${lc(fav)} (${Math.round(share * 100)}% of what they do)`, strength: share });
  }
  const openN = sum(model.opener);
  if (openN >= 3) {
    const fav = ACTIONS.reduce((a, b) => (model.opener[a] >= model.opener[b] ? a : b));
    const share = model.opener[fav] / openN;
    if (share >= 0.5) tells.push({ text: `Opens with ${lc(fav)} ${Math.round(share * 100)}% of the time`, strength: share });
  }
  for (const prev of ACTIONS) {
    const c = model.afterOpp[prev];
    const k = sum(c);
    if (k < 3) continue;
    const fav = ACTIONS.reduce((a, b) => (c[a] >= c[b] ? a : b));
    const share = c[fav] / k;
    if (share >= 0.55) tells.push({ text: `After your ${lc(prev)}, answers with ${lc(fav)} ${Math.round(share * 100)}% of the time`, strength: share });
  }
  return tells.sort((a, b) => b.strength - a.strength).map((t) => t.text).slice(0, 3);
}

/** A seeded rng (mulberry32), so a fight's bot choices can be reproduced from its id and turn. */
export function seededRng(seedText: string): Rng {
  let a = 2166136261;
  for (let i = 0; i < seedText.length; i++) a = Math.imul(a ^ seedText.charCodeAt(i), 16777619);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
