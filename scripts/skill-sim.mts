/**
 * Skill balance check. Uses the real engine.
 *
 *   node --experimental-strip-types --no-warnings scripts/skill-sim.mts [fightsPerStrategy]
 *
 * For every single skill and every pair of skills, side A carries the loadout and
 * side B carries nothing. Both sides play the SAME strategy, so any gap is the
 * skill's edge. Fights are real three-move turns (resolveTurn). Prints JSON;
 * exits 1 if a loadout breaks its ceiling.
 */
import {
  BEATS, MOVES, NAMED_COMBOS, RULES, SKILLS, freshFighter, moveCost, resolveTurn, staminaRegen,
  type FighterState, type Move, type Skill, type TurnCarry,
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
type Combo = [Move, Move, Move];
interface View { me: FighterState; skills: readonly Skill[]; oppTurns: Combo[] }
type Strategy = (v: View, r: Rng) => Combo;

const pick = <T,>(xs: readonly T[], r: Rng) => xs[Math.floor(r() * xs.length)];

/** Builds a combo beat by beat, only choosing moves it can afford as stamina drains within the turn. */
function build(v: View, chooser: (i: number, ok: Move[]) => Move): Combo {
  let st = v.me.stamina;
  const out: Move[] = [];
  for (let i = 0; i < 3; i++) {
    const ok = MOVES.filter((m) => moveCost(m, v.skills) <= st);
    const m = chooser(i, ok.length ? ok : ["block"]);
    out.push(m);
    st = Math.min(RULES.maxStamina, st - Math.min(st, moveCost(m, v.skills)) + staminaRegen(v.skills));
  }
  return out as Combo;
}

const COMBO_LIST: Combo[] = Object.values(NAMED_COMBOS).map((c) => [...c.moves] as Combo);

const STRATS: Record<string, Strategy> = {
  // Throws named combos without planning stamina, like an excited human.
  "combo-thrower": (_, r) => [...pick(COMBO_LIST, r)] as Combo,
  random: (v, r) => build(v, (_, ok) => pick(ok, r)),
  "counter-last-turn": (v, r) => build(v, (i, ok) => {
    const last = v.oppTurns.at(-1)?.[i];
    if (!last) return pick(ok, r);
    const opts = MOVES.filter((m) => BEATS[m].includes(last) && ok.includes(m));
    return opts.length ? pick(opts, r) : pick(ok, r);
  }),
  aggressive: (v, r) => build(v, (_, ok) => (ok.includes("heavy") && r() < 0.6 ? "heavy" : ok.includes("strike") ? "strike" : pick(ok, r))),
  mixed: (v, r) => build(v, (_, ok) => {
    const w: Record<Move, number> = { strike: 3, feint: 3, grapple: 2, block: 1, heavy: 1 };
    const es = ok.map((m) => [m, w[m]] as const);
    let x = r() * es.reduce((s2, [, q]) => s2 + q, 0);
    for (const [m, q] of es) { x -= q; if (x <= 0) return m; }
    return es[es.length - 1][0];
  }),
};

// Both fighters carry 5 bruises in half of the fights, so bruise-related skills are measured too.
function fight(sa: Strategy, sb: Strategy, skA: Skill[], r: Rng, bruises = 0) {
  let a = freshFighter(bruises, skA), b = freshFighter(bruises);
  let carry: TurnCarry = { counterA: false, counterB: false };
  const ta: Combo[] = [], tb: Combo[] = [];
  let beats = 0;
  for (let turn = 0; turn < RULES.maxTurns; turn++) {
    const ca = sa({ me: a, skills: skA, oppTurns: tb }, r);
    const cb = sb({ me: b, skills: [], oppTurns: ta }, r);
    const t = resolveTurn(a, b, ca, cb, skA, [], carry, beats);
    ta.push(ca); tb.push(cb);
    beats += t.beats.length;
    a = t.after.a; b = t.after.b; carry = t.carry;
    if (t.outcome.over) return t.outcome.winner === "a" ? 1 : t.outcome.winner === null ? 0.5 : 0;
  }
  throw new Error("fight did not end");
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
