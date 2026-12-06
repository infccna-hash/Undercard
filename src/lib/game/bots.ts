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

/**
 * How each house fighter thinks, one brain per star. Depth is what a star
 * means and is never a tuning knob: one star keeps each fighter's old depth
 * (Counterpunch, Old Timer and the Keeper look three turns ahead, the rest
 * one), two and three stars look three turns ahead. Wobble and habit are tuned
 * per rung so the whole ladder climbs: scripts/basement-gate.mts measures
 * every rung against BASELINE and fails a rung outside its band
 * (houseBandOf), or clearly weaker than the rung below it.
 *
 * One star is NOT the fighter as before: its wobble and habit changed too.
 * Before 6 Dec 2026 (wobble, habit) were: Coin Flip 30; Wall 8, block 14;
 * Haymaker 6, heavy 16 advance 3; Liar 6, feint 9 retreat 5; Clinch King 5,
 * grapple 10 shove 6 advance 3; Mirror Man 3; Counterpunch 7, block 4;
 * Old Timer 3; Keeper 0.5. Every house fight without a tier is a one-star
 * fight (opponents.ts), so this reaches more than the Basement page: the
 * welcome fight against the Wall, the dashboard's nightly fight against the
 * next house fighter you haven't beaten, Spar on a house fighter's profile,
 * Run it back after any house fight (always one star, whatever the star of
 * the fight before), and the Keeper in the Hour (the Hour page starts him at
 * one star, outside the campaign). The Keeper in the Hour is the biggest
 * change: wobble 0.5 -> 15.
 *
 * First tuned 6 Dec 2026 on tuning seeds, 40 fights a three-turn rung and
 * 300 a one-turn rung (three-turn fights cost ~2-6 s each): a first pass for
 * the full gate run to confirm, not a measurement. Haymaker at two and three
 * stars is a known miss (KNOWN in the gate).
 */
export const HOUSE_LADDER: Record<HouseStyle, readonly [Brain, Brain, Brain]> = {
  random: [{ depth: 1, noise: 30 }, { depth: 3, noise: 21 }, { depth: 3, noise: 12 }],
  wall: [{ depth: 1, noise: 8, style: { block: 5 } }, { depth: 3, noise: 30, style: { block: 5 } }, { depth: 3, noise: 17, style: { block: 5 } }],
  haymaker: [{ depth: 1, noise: 45, style: { heavy: 5, advance: 3 } }, { depth: 3, noise: 45, style: { heavy: 5, advance: 3 } }, { depth: 3, noise: 35, style: { heavy: 5, advance: 3 } }],
  liar: [{ depth: 1, noise: 9, style: { feint: 5, retreat: 3 } }, { depth: 3, noise: 12, style: { feint: 5, retreat: 3 } }, { depth: 3, noise: 6, style: { feint: 5, retreat: 3 } }],
  clinch: [{ depth: 1, noise: 5, style: { grapple: 4, shove: 2, advance: 1 } }, { depth: 3, noise: 23, style: { grapple: 4, shove: 2, advance: 1 } }, { depth: 3, noise: 12, style: { grapple: 4, shove: 2, advance: 1 } }],
  mirror: [{ depth: 1, noise: 6 }, { depth: 3, noise: 21 }, { depth: 3, noise: 9 }],
  counter: [{ depth: 3, noise: 31, style: { block: 4 } }, { depth: 3, noise: 20, style: { block: 4 } }, { depth: 3, noise: 12, style: { block: 4 } }],
  adaptive: [{ depth: 3, noise: 25 }, { depth: 3, noise: 18 }, { depth: 3, noise: 7 }],
  keeper: [{ depth: 3, noise: 15 }, { depth: 3, noise: 10 }, { depth: 3, noise: 5 }],
};

/**
 * The share of points each rung must take from BASELINE (house wins + half the
 * draws, the player moving first), by stage and star. One star climbs from
 * Coin Flip to Old Timer so a newcomer wins most of it; each star moves the
 * whole ladder up 15 points; the Keeper sits above the stages, and the
 * championship above him.
 *
 * Written 6 Dec 2026 from a 30-fight look at the old ladder (one star 3-60%,
 * two and three stars 83-97%: a three-turn brain at wobble 1-3 wins ~90%),
 * not from a full run. Re-derive once from the first full gate run, and
 * write that measurement here.
 */
const STAGE_BANDS: readonly [number, number][] = [
  [0.0, 0.15], [0.1, 0.25], [0.2, 0.35], [0.25, 0.4], [0.3, 0.45], [0.35, 0.5], [0.4, 0.55], [0.45, 0.6],
];
const KEEPER_BANDS: readonly [number, number][] = [[0.55, 0.7], [0.65, 0.8], [0.75, 0.9], [0.8, 0.95]];
const STAR_STEP = 0.15;
export function houseBandOf(style: HouseStyle, tier: number): [number, number] {
  const t = Math.max(1, Math.min(CHAMPION_TIER, Math.floor(tier) || 1));
  if (style === "keeper") return [...KEEPER_BANDS[t - 1]] as [number, number];
  const [lo, hi] = STAGE_BANDS[HOUSE_STYLES.indexOf(style)];
  const up = STAR_STEP * (Math.min(t, MAX_TIER) - 1);
  return [Math.round((lo + up) * 100) / 100, Math.round((hi + up) * 100) / 100];
}

/** The championship: the Keeper at his sharpest. */
export const CHAMPION_BRAIN: Brain = { depth: 3, noise: 4 };

/** Each fighter at one star. */
export const HOUSE_BRAINS: Record<HouseStyle, Brain> = Object.fromEntries(HOUSE_STYLES.map((s) => [s, HOUSE_LADDER[s][0]])) as Record<HouseStyle, Brain>;

/** Who every rung is measured against: a fresh fighter who thinks one turn (the gyms' baseline too). */
export const BASELINE: Brain = { depth: 1, noise: 3 };

/**
 * Every house fighter wobbles at least this much, the champion too. With no
 * wobble a fighter plays the same fight every time: a player solves it once
 * and replays the answer.
 */
export const MIN_NOISE = 1;

/** No habit weighs more than this on one action: past 5 a brain stops weighing the fight and repeats the move (measured on the gyms roster, 5 Dec 2026). */
export const MAX_HABIT = 5;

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

/**
 * The skills each house fighter carries. The game reads them from the
 * database (profiles.equipped_skills, set in migrations 20261202020000 and
 * 20261202040000); this copy is what the Basement gate measures with, and
 * bots.test.ts keeps the two from drifting by reading those migrations.
 */
export const HOUSE_SKILLS: Record<HouseStyle, readonly string[]> = {
  random: ["quick_jab"],
  wall: ["iron_guard"],
  haymaker: ["heavy_hands"],
  liar: ["slippery"],
  clinch: ["clinch_master"],
  mirror: ["thick_skin"],
  counter: ["finisher"],
  adaptive: ["ring_general"],
  keeper: ["ring_general", "iron_guard"],
};

export function houseStyleOf(p: { house_style?: string | null }): Style_ | null {
  return isHouseStyle(p.house_style) ? (HOUSE_FIGHTING_STYLE[p.house_style] ?? null) : null;
}

/**
 * The Basement campaign: every house fighter at three difficulties, plus the
 * championship. Each star is harder than the one before, measured
 * (scripts/basement-gate.mts), not assumed.
 */
export const MAX_TIER = 3;
export const CHAMPION_TIER = 4;
export function houseBrain(style: HouseStyle, tier = 1): Brain {
  if (tier >= CHAMPION_TIER) return CHAMPION_BRAIN;
  return HOUSE_LADDER[style][Math.max(1, Math.min(MAX_TIER, Math.floor(tier) || 1)) - 1];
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
