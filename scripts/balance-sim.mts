/**
 * Combat balance simulation. Uses the real engine unchanged.
 *
 *   node --experimental-strip-types scripts/balance-sim.mts [fightsPerPairing] [seed]
 *
 * Round-robin of every ordered pair of strategies (both sides, mirrors included),
 * under several starting conditions, plus the stage game's equilibrium.
 * Output: JSON on stdout (summary tables are derived from it in the audit report).
 */
import {
  BEATS, MOVES, MOVE_INFO, RULES, affordableMoves, checkOutcome, freshFighter, resolveRound,
  type FighterState, type Move,
} from "../src/lib/game/engine.ts";

const N = Number(process.argv[2] ?? 300);
const SEED = Number(process.argv[3] ?? 20261202);

// ---------------------------------------------------------------- rng
function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rng = () => number;
const pick = <T,>(xs: readonly T[], r: Rng) => xs[Math.floor(r() * xs.length)];
function weighted(ws: Partial<Record<Move, number>>, r: Rng): Move {
  const entries = Object.entries(ws).filter(([, w]) => (w ?? 0) > 0) as [Move, number][];
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let x = r() * total;
  for (const [m, w] of entries) { x -= w; if (x <= 0) return m; }
  return entries.at(-1)![0];
}

// ---------------------------------------------------------------- stage game
/** Payoff to row player for one exchange: damage dealt minus damage taken. */
function payoff(x: Move, y: Move): number {
  const fresh = freshFighter(0);
  const r = resolveRound(fresh, fresh, x, y);
  return r.damageToB - r.damageToA;
}
/** Equilibrium of the symmetric zero-sum stage game by fictitious play (converges for zero-sum). */
function stageEquilibrium(iters = 200000) {
  const counts: Record<Move, number> = { strike: 1, heavy: 1, block: 1, grapple: 1, feint: 1 };
  for (let t = 0; t < iters; t++) {
    const total = MOVES.reduce((s, m) => s + counts[m], 0);
    let best: Move = "strike", bestV = -Infinity;
    for (const m of MOVES) {
      const v = MOVES.reduce((s, o) => s + (counts[o] / total) * payoff(m, o), 0);
      if (v > bestV) { bestV = v; best = m; }
    }
    counts[best]++;
  }
  const total = MOVES.reduce((s, m) => s + counts[m], 0);
  const mix = Object.fromEntries(MOVES.map((m) => [m, counts[m] / total])) as Record<Move, number>;
  const values = Object.fromEntries(MOVES.map((m) => [m, MOVES.reduce((s, o) => s + mix[o] * payoff(m, o), 0)]));
  return { mix, valueOfEachMoveAgainstMix: values };
}
const EQ = stageEquilibrium();

// ---------------------------------------------------------------- strategies
interface View { me: FighterState; opp: FighterState; myMoves: (Move | "stumble")[]; oppMoves: (Move | "stumble")[]; round: number }
type Strategy = (v: View, r: Rng) => Move;

const affordable = (s: FighterState) => affordableMoves(s);
const beatersOf = (m: Move) => MOVES.filter((x) => BEATS[x].includes(m));
const cheapestAffordable = (s: FighterState, ms: Move[]) =>
  ms.filter((m) => s.stamina >= MOVE_INFO[m].cost).sort((a, b) => MOVE_INFO[a].cost - MOVE_INFO[b].cost)[0];

const STRATEGIES: Record<string, Strategy> = {
  random: (v, r) => pick(affordable(v.me), r),
  "always-strike": () => "strike",
  "always-heavy": () => "heavy",
  "always-block": () => "block",
  "always-grapple": () => "grapple",
  "always-feint": () => "feint",
  "heavy-when-able": (v) => (v.me.stamina >= 25 ? "heavy" : v.me.stamina >= 10 ? "strike" : "block"),
  defensive: (v, r) => weighted({ block: 3, feint: v.me.stamina >= 10 ? 1 : 0, grapple: v.me.stamina >= 15 ? 1 : 0 }, r),
  "counter-last": (v, r) => {
    const last = v.oppMoves.at(-1);
    if (!last || last === "stumble") return pick(affordable(v.me), r);
    const opts = beatersOf(last).filter((m) => v.me.stamina >= MOVE_INFO[m].cost);
    return opts.length ? pick(opts, r) : "block";
  },
  "counter-the-counter": (v, r) => {
    const mine = v.myMoves.at(-1);
    if (!mine || mine === "stumble") return pick(affordable(v.me), r);
    // opponent who counters my last move will play a beater of it; beat that.
    const theirGuess = beatersOf(mine);
    const opts = MOVES.filter((m) => theirGuess.some((g) => BEATS[m].includes(g)) && v.me.stamina >= MOVE_INFO[m].cost);
    return opts.length ? pick(opts, r) : "block";
  },
  "adaptive-frequency": (v, r) => {
    // best response to the opponent's observed move frequencies (Laplace-smoothed), stamina permitting
    const freq: Record<string, number> = { strike: 1, heavy: 1, block: 1, grapple: 1, feint: 1 };
    for (const m of v.oppMoves) if (m !== "stumble") freq[m]++;
    const total = Object.values(freq).reduce((s, x) => s + x, 0);
    let best: Move[] = [], bestV = -Infinity;
    for (const m of affordable(v.me)) {
      const val = MOVES.reduce((s, o) => s + (freq[o] / total) * payoff(m, o), 0);
      if (val > bestV + 1e-9) { bestV = val; best = [m]; } else if (Math.abs(val - bestV) < 1e-9) best.push(m);
    }
    return best.length ? pick(best, r) : "block";
  },
  "stamina-saver": (v, r) => {
    const keep = 40;
    const opts = MOVES.filter((m) => v.me.stamina - MOVE_INFO[m].cost >= keep);
    return opts.length ? pick(opts, r) : cheapestAffordable(v.me, ["block"]) ?? "block";
  },
  "equilibrium-mix": (v, r) => {
    const ws: Partial<Record<Move, number>> = {};
    for (const m of affordable(v.me)) ws[m] = EQ.mix[m];
    return Object.values(ws).some((w) => (w ?? 0) > 0) ? weighted(ws, r) : "block";
  },
};
const NAMES = Object.keys(STRATEGIES);

// ---------------------------------------------------------------- fight
interface FightResult { winner: "a" | "b" | null; reason: string; rounds: number; movesA: (Move | "stumble")[]; stumblesA: number; stumblesB: number }
function fight(sa: Strategy, sb: Strategy, bruisesA: number, bruisesB: number, r: Rng): FightResult {
  let a = freshFighter(bruisesA), b = freshFighter(bruisesB);
  const ma: (Move | "stumble")[] = [], mb: (Move | "stumble")[] = [];
  let stA = 0, stB = 0;
  for (let round = 1; ; round++) {
    const pa = sa({ me: a, opp: b, myMoves: ma, oppMoves: mb, round }, r);
    const pb = sb({ me: b, opp: a, myMoves: mb, oppMoves: ma, round }, r);
    const res = resolveRound(a, b, pa, pb);
    ma.push(res.moveA); mb.push(res.moveB);
    if (res.moveA === "stumble") stA++;
    if (res.moveB === "stumble") stB++;
    a = res.after.a; b = res.after.b;
    const o = checkOutcome(a, b, round);
    if (o.over) return { winner: o.winner, reason: o.reason, rounds: round, movesA: ma, stumblesA: stA, stumblesB: stB };
  }
}

// ---------------------------------------------------------------- run
const CONDITIONS = [
  { name: "fresh-vs-fresh", bruisesA: 0, bruisesB: 0 },
  { name: "5-bruises-vs-fresh", bruisesA: 5, bruisesB: 0 },
  { name: "10-bruises-vs-fresh", bruisesA: 10, bruisesB: 0 },
];

const rng = mulberry32(SEED);
let totalFights = 0;
const out: Record<string, unknown> = {};

for (const cond of CONDITIONS) {
  const matrix: Record<string, Record<string, { score: number; draws: number; rounds: number; ko: number }>> = {};
  const perStrategy: Record<string, { score: number; n: number; stumbles: number; rounds: number; moves: Record<string, number> }> = {};
  for (const x of NAMES) perStrategy[x] = { score: 0, n: 0, stumbles: 0, rounds: 0, moves: {} };
  for (const x of NAMES) {
    matrix[x] = {};
    for (const y of NAMES) {
      let score = 0, draws = 0, rounds = 0, ko = 0;
      for (let i = 0; i < N; i++) {
        const f = fight(STRATEGIES[x], STRATEGIES[y], cond.bruisesA, cond.bruisesB, rng);
        totalFights++;
        const s = f.winner === "a" ? 1 : f.winner === null ? 0.5 : 0;
        score += s; if (f.winner === null) draws++;
        rounds += f.rounds; if (f.reason === "knockout") ko++;
        perStrategy[x].score += s; perStrategy[x].n++; perStrategy[x].stumbles += f.stumblesA; perStrategy[x].rounds += f.rounds;
        for (const m of f.movesA) perStrategy[x].moves[m] = (perStrategy[x].moves[m] ?? 0) + 1;
      }
      matrix[x][y] = { score: score / N, draws: draws / N, rounds: rounds / N, ko: ko / N };
    }
  }
  out[cond.name] = {
    // A's score as side A, averaged over every opponent strategy (field = all strategies equally)
    fieldScore: Object.fromEntries(NAMES.map((x) => [x, +(perStrategy[x].score / perStrategy[x].n).toFixed(4)])),
    stumblesPerFight: Object.fromEntries(NAMES.map((x) => [x, +(perStrategy[x].stumbles / perStrategy[x].n).toFixed(3)])),
    avgRounds: Object.fromEntries(NAMES.map((x) => [x, +(perStrategy[x].rounds / perStrategy[x].n).toFixed(2)])),
    moveShare: Object.fromEntries(NAMES.map((x) => {
      const t = Object.values(perStrategy[x].moves).reduce((s, v) => s + v, 0);
      return [x, Object.fromEntries(Object.entries(perStrategy[x].moves).map(([m, c]) => [m, +(c / t).toFixed(3)]))];
    })),
    matrix,
  };
}

console.log(JSON.stringify({
  seed: SEED, fightsPerPairing: N, strategies: NAMES, conditions: CONDITIONS.map((c) => c.name), totalFights,
  rules: { RULES, MOVE_INFO },
  stagePayoff: Object.fromEntries(MOVES.map((m) => [m, Object.fromEntries(MOVES.map((o) => [o, payoff(m, o)]))])),
  stageEquilibrium: EQ,
  results: out,
}, null, 1));
