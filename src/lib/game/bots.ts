/**
 * Move choosers for opponents who aren't at the keyboard.
 *
 *   house fighters: eight fixed styles, each with a readable "tell"
 *   ghosts: a model of a real player's habits, learned from their past rounds
 *
 * Pure and deterministic given an rng, so it's testable (bots.test.ts) and the
 * same in every environment. Bots always choose among affordable moves, so
 * they never stumble on purpose.
 */
import { BEATS, MOVES, MOVE_INFO, resolveRound, freshFighter, type FighterState, type Move } from "./engine";

export type Rng = () => number;
export type Played = Move | "stumble";

export interface BotView {
  me: FighterState;
  opp: FighterState;
  myMoves: Played[]; // oldest first
  oppMoves: Played[];
}

export const HOUSE_STYLES = ["random", "wall", "haymaker", "liar", "clinch", "mirror", "counter", "adaptive", "keeper"] as const;
export type HouseStyle = (typeof HOUSE_STYLES)[number];

export function isHouseStyle(s: unknown): s is HouseStyle {
  return typeof s === "string" && (HOUSE_STYLES as readonly string[]).includes(s);
}

const affordable = (s: FighterState) => MOVES.filter((m) => s.stamina >= MOVE_INFO[m].cost);

function weighted(ws: Partial<Record<Move, number>>, allowed: Move[], rng: Rng): Move {
  const entries = allowed.map((m) => [m, Math.max(0, ws[m] ?? 0)] as const).filter(([, w]) => w > 0);
  if (!entries.length) return allowed.length ? allowed[Math.floor(rng() * allowed.length)] : "block";
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let x = rng() * total;
  for (const [m, w] of entries) {
    x -= w;
    if (x <= 0) return m;
  }
  return entries[entries.length - 1][0];
}

const lastReal = (xs: Played[]) => {
  for (let i = xs.length - 1; i >= 0; i--) if (xs[i] !== "stumble") return xs[i] as Move;
  return undefined;
};

/** Damage dealt minus damage taken for one fresh exchange. */
export function exchangeValue(mine: Move, theirs: Move) {
  const f = freshFighter(0);
  const r = resolveRound(f, f, mine, theirs);
  return r.damageToB - r.damageToA;
}

export function houseMove(style: HouseStyle, v: BotView, rng: Rng): Move {
  const ok = affordable(v.me);
  const theirLast = lastReal(v.oppMoves);
  switch (style) {
    case "random":
      return weighted({ strike: 1, heavy: 1, block: 1, grapple: 1, feint: 1 }, ok, rng);
    case "wall":
      return weighted({ block: 55, strike: 25, grapple: 15, feint: 5 }, ok, rng);
    case "haymaker":
      if (ok.includes("heavy") && rng() < 0.85) return "heavy";
      return weighted({ strike: 60, block: 30, feint: 10 }, ok, rng);
    case "liar":
      return weighted({ feint: 55, strike: 25, grapple: 20 }, ok, rng);
    case "clinch":
      return weighted({ grapple: 55, strike: 25, block: 20 }, ok, rng);
    case "mirror":
      if (theirLast && ok.includes(theirLast) && rng() < 0.9) return theirLast;
      return weighted({ strike: 1, block: 1, feint: 1 }, ok, rng);
    case "counter": {
      if (!theirLast || rng() < 0.15) return weighted({ strike: 1, grapple: 1, feint: 1, block: 1 }, ok, rng);
      const beaters = MOVES.filter((m) => BEATS[m].includes(theirLast) && ok.includes(m));
      return beaters.length ? beaters[Math.floor(rng() * beaters.length)] : weighted({ block: 1 }, ok, rng);
    }
    case "keeper":
    case "adaptive": {
      // Best response to the opponent's observed habits, with a little noise so it can be beaten.
      if (v.oppMoves.length < 2 || rng() < 0.2) return weighted({ strike: 3, feint: 3, grapple: 2, block: 1, heavy: 1 }, ok, rng);
      const freq: Record<Move, number> = { strike: 1, heavy: 1, block: 1, grapple: 1, feint: 1 };
      for (const m of v.oppMoves) if (m !== "stumble") freq[m] += 1;
      // Weight recent rounds double.
      for (const m of v.oppMoves.slice(-3)) if (m !== "stumble") freq[m] += 1;
      const total = MOVES.reduce((s, m) => s + freq[m], 0);
      let best: Move[] = [];
      let bestV = -Infinity;
      for (const m of ok) {
        const val = MOVES.reduce((s, o) => s + (freq[o] / total) * exchangeValue(m, o), 0);
        if (val > bestV + 1e-9) { bestV = val; best = [m]; }
        else if (Math.abs(val - bestV) < 1e-9) best.push(m);
      }
      return best.length ? best[Math.floor(rng() * best.length)] : "block";
    }
  }
}

/**
 * The Keeper reads the shape of your combos: for each beat position (first,
 * second, third) he answers what you've thrown in that slot before, recent
 * turns counting most. A little noise keeps him beatable; so does changing shape.
 */
export function keeperMove(v: BotView, beat: number, rng: Rng, beatsPerTurn = 3): Move {
  const ok = affordable(v.me);
  const inSlot = v.oppMoves.filter((m, j) => j % beatsPerTurn === beat && m !== "stumble") as Move[];
  if (!inSlot.length || rng() < 0.15) return houseMove("adaptive", v, rng);
  const freq: Record<Move, number> = { strike: 0.5, heavy: 0.5, block: 0.5, grapple: 0.5, feint: 0.5 };
  inSlot.forEach((m, k) => (freq[m] += 1 + k)); // later turns weigh more
  const total = MOVES.reduce((s, m) => s + freq[m], 0);
  let best: Move[] = [];
  let bestV = -Infinity;
  for (const m of ok) {
    const val = MOVES.reduce((s, o) => s + (freq[o] / total) * exchangeValue(m, o), 0);
    if (val > bestV + 1e-9) { bestV = val; best = [m]; }
    else if (Math.abs(val - bestV) < 1e-9) best.push(m);
  }
  return best.length ? best[Math.floor(rng() * best.length)] : "block";
}

// ---------------------------------------------------------------------------
// Ghosts
// ---------------------------------------------------------------------------

/** One decision a real player made: what they threw, and what had just happened. */
export interface GhostSample {
  move: Move;
  round: number;
  prevOwn?: Move;
  prevOpp?: Move;
}

type Counts = Record<Move, number>;
const zero = (): Counts => ({ strike: 0, heavy: 0, block: 0, grapple: 0, feint: 0 });

export interface GhostModel {
  samples: number;
  overall: Counts;
  opener: Counts;
  afterOpp: Record<Move, Counts>;
  afterOwn: Record<Move, Counts>;
}

/** A ghost needs this many recorded decisions before others can fight it. */
export const GHOST_MIN_SAMPLES = 8;

export function buildGhostModel(samples: GhostSample[]): GhostModel {
  const model: GhostModel = {
    samples: samples.length,
    overall: zero(),
    opener: zero(),
    afterOpp: { strike: zero(), heavy: zero(), block: zero(), grapple: zero(), feint: zero() },
    afterOwn: { strike: zero(), heavy: zero(), block: zero(), grapple: zero(), feint: zero() },
  };
  for (const s of samples) {
    model.overall[s.move]++;
    if (s.round === 1) model.opener[s.move]++;
    if (s.prevOpp) model.afterOpp[s.prevOpp][s.move]++;
    if (s.prevOwn) model.afterOwn[s.prevOwn][s.move]++;
  }
  return model;
}

const sum = (c: Counts) => MOVES.reduce((s, m) => s + c[m], 0);

/**
 * Plays like the player: blends what they do after the opponent's last move,
 * after their own last move, and overall, trusting each in proportion to how
 * much evidence it has. Only affordable moves are considered.
 */
export function ghostMove(model: GhostModel, v: BotView, rng: Rng): Move {
  const ok = affordable(v.me);
  const blend = zero();
  const add = (c: Counts, weight: number) => {
    const n = sum(c);
    if (!n) return;
    const trust = weight * (n / (n + 3)); // little evidence → little influence
    for (const m of MOVES) blend[m] += trust * (c[m] / n);
  };
  if (v.myMoves.length === 0) {
    add(model.opener, 1);
  } else {
    const opp = lastReal(v.oppMoves);
    const own = lastReal(v.myMoves);
    if (opp) add(model.afterOpp[opp], 0.6);
    if (own) add(model.afterOwn[own], 0.25);
  }
  add(model.overall, 0.15);
  for (const m of MOVES) blend[m] += 0.01; // never fully predictable
  return weighted(blend, ok, rng);
}

/** Plain-language tells for a ghost, strongest first. Used on profiles and in fights. */
export function ghostTells(model: GhostModel): string[] {
  const tells: { text: string; strength: number }[] = [];
  const n = sum(model.overall);
  if (n) {
    const fav = MOVES.reduce((a, b) => (model.overall[a] >= model.overall[b] ? a : b));
    const share = model.overall[fav] / n;
    tells.push({ text: `Favourite move: ${MOVE_INFO[fav].label.toLowerCase()} (${Math.round(share * 100)}% of rounds)`, strength: share });
  }
  const openN = sum(model.opener);
  if (openN >= 3) {
    const fav = MOVES.reduce((a, b) => (model.opener[a] >= model.opener[b] ? a : b));
    const share = model.opener[fav] / openN;
    if (share >= 0.5) tells.push({ text: `Opens with ${MOVE_INFO[fav].label.toLowerCase()} ${Math.round(share * 100)}% of the time`, strength: share });
  }
  for (const prev of MOVES) {
    const c = model.afterOpp[prev];
    const k = sum(c);
    if (k < 3) continue;
    const fav = MOVES.reduce((a, b) => (c[a] >= c[b] ? a : b));
    const share = c[fav] / k;
    if (share >= 0.55) {
      tells.push({
        text: `After you throw ${MOVE_INFO[prev].label.toLowerCase()}, answers with ${MOVE_INFO[fav].label.toLowerCase()} ${Math.round(share * 100)}% of the time`,
        strength: share,
      });
    }
  }
  return tells.sort((a, b) => b.strength - a.strength).map((t) => t.text).slice(0, 3);
}

/** A seeded rng (mulberry32), so a fight's bot choices can be reproduced from its id and round. */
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
