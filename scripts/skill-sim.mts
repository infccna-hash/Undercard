/**
 * Skill balance check. Uses the real engine.
 *
 *   node --experimental-strip-types --no-warnings scripts/skill-sim.mts [fightsPerStrategy]
 *
 * For every single skill and every pair of skills, side A carries the loadout and
 * side B carries nothing. Both sides play the SAME strategy, so any gap is the
 * skill's edge. Prints JSON; exits 1 if a loadout breaks its ceiling.
 */
import {
  BEATS, MOVES, SKILLS, affordableMoves, checkOutcome, freshFighter, resolveRound,
  type FighterState, type Move, type Skill,
} from "../src/lib/game/engine.ts";

const N = Number(process.argv[2] ?? 2000);
const CEILING_SINGLE = 0.58;
const CEILING_PAIR = 0.65;

function rngFrom(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rng = () => number;
interface View { me: FighterState; skills: readonly Skill[]; oppMoves: (Move | "stumble")[] }
type Strategy = (v: View, r: Rng) => Move;

const pick = <T,>(xs: T[], r: Rng) => xs[Math.floor(r() * xs.length)];
// One-exchange equilibrium of the base game (from scripts/balance-sim.mts).
const EQ: Record<Move, number> = { strike: 0.366, heavy: 0.023, block: 0.052, grapple: 0.257, feint: 0.302 };

const STRATS: Record<string, Strategy> = {
  random: (v, r) => pick(affordableMoves(v.me, v.skills), r),
  "equilibrium-mix": (v, r) => {
    const ok = affordableMoves(v.me, v.skills);
    const total = ok.reduce((s, m) => s + EQ[m], 0);
    let x = r() * total;
    for (const m of ok) { x -= EQ[m]; if (x <= 0) return m; }
    return ok[ok.length - 1] ?? "block";
  },
  "counter-last": (v, r) => {
    const last = v.oppMoves.at(-1);
    const ok = affordableMoves(v.me, v.skills);
    if (!last || last === "stumble") return pick(ok, r);
    const opts = MOVES.filter((m) => BEATS[m].includes(last) && ok.includes(m));
    return opts.length ? pick(opts, r) : "block";
  },
  "heavy-when-able": (v) => (affordableMoves(v.me, v.skills).includes("heavy") ? "heavy" : "strike"),
};

// Both fighters carry 5 bruises in half of the fights, so bruise-related skills are measured too.
function fight(sa: Strategy, sb: Strategy, skA: Skill[], r: Rng, bruises = 0) {
  let a = freshFighter(bruises, skA), b = freshFighter(bruises);
  const ma: (Move | "stumble")[] = [], mb: (Move | "stumble")[] = [];
  for (let round = 1; ; round++) {
    const pa = sa({ me: a, skills: skA, oppMoves: mb }, r);
    const pb = sb({ me: b, skills: [], oppMoves: ma }, r);
    const res = resolveRound(a, b, pa, pb, skA, []);
    ma.push(res.moveA); mb.push(res.moveB);
    a = res.after.a; b = res.after.b;
    const o = checkOutcome(a, b, round);
    if (o.over) return o.winner === "a" ? 1 : o.winner === null ? 0.5 : 0;
  }
}

const loadouts: Skill[][] = [[]];
for (const s of SKILLS) loadouts.push([s]);
for (let i = 0; i < SKILLS.length; i++) for (let j = i + 1; j < SKILLS.length; j++) loadouts.push([SKILLS[i], SKILLS[j]]);

const r = rngFrom(20261202);
const rows: { loadout: string; score: number; perStrategy: Record<string, number>; overCeiling: boolean }[] = [];
let total = 0;
for (const lo of loadouts) {
  const per: Record<string, number> = {};
  let sum = 0;
  for (const [name, st] of Object.entries(STRATS)) {
    let sc = 0;
    for (let i = 0; i < N; i++) sc += fight(st, st, lo, r, i % 2 === 0 ? 0 : 5);
    per[name] = +(sc / N).toFixed(3);
    sum += sc;
    total += N;
  }
  const score = sum / (N * Object.keys(STRATS).length);
  const ceiling = lo.length === 0 ? 1 : lo.length === 1 ? CEILING_SINGLE : CEILING_PAIR;
  rows.push({ loadout: lo.join(" + ") || "(none)", score: +score.toFixed(3), perStrategy: per, overCeiling: score > ceiling });
}
rows.sort((x, y) => y.score - x.score);
console.log(JSON.stringify({ fights: total, ceilings: { single: CEILING_SINGLE, pair: CEILING_PAIR }, rows }, null, 1));
process.exit(rows.some((x) => x.overCeiling) ? 1 : 0);
