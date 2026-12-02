/**
 * Combo balance check. Uses the real engine (resolveTurn), unchanged.
 *
 *   node --experimental-strip-types --no-warnings scripts/combo-sim.mts [fightsPerPairing]
 *
 * Round-robin of combo strategies, both sides of every pairing. Checks that:
 *   - no strategy crushes unpredictable (random) play (VS_RANDOM_CEILING).
 *     Beating the whole field by a lot is expected for pattern readers, because
 *     most of the field is fixed patterns; that's the skill the game rewards.
 *   - every fixed combo has a counter strategy that beats it (EXPLOIT_FLOOR)
 *   - going first gives no edge (random mirror within 0.45 to 0.55)
 * Prints JSON; exits 1 if a check fails.
 */
import {
  BEATS, MOVES, MOVE_INFO, NAMED_COMBOS, RULES, freshFighter, moveCost, resolveTurn,
  type FighterState, type Move, type TurnCarry,
} from "../src/lib/game/engine.ts";

const N = Number(process.argv[2] ?? 300);
const VS_RANDOM_CEILING = 0.75;
const EXPLOIT_FLOOR = 0.7;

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
interface View { me: FighterState; oppTurns: Combo[]; myTurns: Combo[] }
type Strategy = (v: View, r: Rng) => Combo;

const pick = <T,>(xs: readonly T[], r: Rng) => xs[Math.floor(r() * xs.length)];

/** Builds a combo beat by beat, only choosing moves it can afford as stamina drains within the turn. */
function build(v: View, chooser: (i: number, ok: Move[]) => Move): Combo {
  let st = v.me.stamina;
  const out: Move[] = [];
  for (let i = 0; i < 3; i++) {
    const ok = MOVES.filter((m) => moveCost(m) <= st);
    const m = chooser(i, ok.length ? ok : ["block"]);
    out.push(m);
    st = Math.min(RULES.maxStamina, st - Math.min(st, MOVE_INFO[m].cost) + RULES.staminaRegen);
  }
  return out as Combo;
}

const fixed = (c: readonly Move[]): Strategy => () => [...c] as Combo;
const weighted = (ws: Partial<Record<Move, number>>, ok: Move[], r: Rng) => {
  const es = ok.map((m) => [m, ws[m] ?? 0] as const).filter(([, w]) => w > 0);
  if (!es.length) return pick(ok, r);
  let x = r() * es.reduce((s, [, w]) => s + w, 0);
  for (const [m, w] of es) { x -= w; if (x <= 0) return m; }
  return es[es.length - 1][0];
};

const STRATS: Record<string, Strategy> = {
  random: (v, r) => build(v, (_, ok) => pick(ok, r)),
  "strike-spam": fixed(["strike", "strike", "strike"]),
  defensive: (v, r) => build(v, (_, ok) => weighted({ block: 6, feint: 2, grapple: 2 }, ok, r)),
  "counter-last-turn": (v, r) => build(v, (i, ok) => {
    const last = v.oppTurns.at(-1)?.[i];
    if (!last) return pick(ok, r);
    const opts = MOVES.filter((m) => BEATS[m].includes(last) && ok.includes(m));
    return opts.length ? pick(opts, r) : pick(ok, r);
  }),
  adaptive: (v, r) => build(v, (i, ok) => {
    // best response to the opponent's habits at this beat position
    const f: Record<Move, number> = { strike: 1, heavy: 1, block: 1, grapple: 1, feint: 1 };
    for (const t of v.oppTurns) f[t[i]] += 1;
    let best: Move[] = [], bestV = -Infinity;
    for (const m of ok) {
      const val = MOVES.reduce((s, o) => s + f[o] * (BEATS[m].includes(o) ? MOVE_INFO[m].damage : BEATS[o].includes(m) ? -MOVE_INFO[o].damage : 0), 0);
      if (val > bestV) { bestV = val; best = [m]; } else if (val === bestV) best.push(m);
    }
    return pick(best, r);
  }),
  "named-rotation": (v, r) => [...pick(Object.values(NAMED_COMBOS), r).moves] as Combo,
};
for (const [k, c] of Object.entries(NAMED_COMBOS)) STRATS[`always-${k}`] = fixed(c.moves);
const NAMES = Object.keys(STRATS);

function fight(sa: Strategy, sb: Strategy, r: Rng) {
  let a = freshFighter(0), b = freshFighter(0);
  let carry: TurnCarry = { counterA: false, counterB: false };
  const ta: Combo[] = [], tb: Combo[] = [];
  let beats = 0, combos = 0, counters = 0;
  for (let turn = 0; turn < RULES.maxTurns; turn++) {
    const ca = sa({ me: a, oppTurns: tb, myTurns: ta }, r);
    const cb = sb({ me: b, oppTurns: ta, myTurns: tb }, r);
    const t = resolveTurn(a, b, ca, cb, [], [], carry, beats);
    ta.push(ca); tb.push(cb);
    beats += t.beats.length;
    combos += (t.landed.a ? 1 : 0) + (t.landed.b ? 1 : 0);
    counters += t.beats.reduce((s, x) => s + x.tags.filter((g) => g.kind === "counter").length, 0);
    a = t.after.a; b = t.after.b; carry = t.carry;
    if (t.outcome.over) {
      return { score: t.outcome.winner === "a" ? 1 : t.outcome.winner === null ? 0.5 : 0, turns: turn + 1, ko: t.outcome.reason === "knockout", combos, counters };
    }
  }
  throw new Error("fight did not end");
}

const r = rngFrom(20261202);
const matrix: Record<string, Record<string, number>> = {};
const field: Record<string, number> = {};
let total = 0, turns = 0, kos = 0, combos = 0, counters = 0;
for (const x of NAMES) {
  matrix[x] = {};
  let fs = 0;
  for (const y of NAMES) {
    let sc = 0;
    for (let i = 0; i < N; i++) {
      const f = fight(STRATS[x], STRATS[y], r);
      sc += f.score; turns += f.turns; kos += f.ko ? 1 : 0; combos += f.combos; counters += f.counters; total++;
    }
    matrix[x][y] = +(sc / N).toFixed(3);
    fs += sc / N;
  }
  field[x] = +(fs / NAMES.length).toFixed(3);
}

const failures: string[] = [];
for (const x of NAMES) if (matrix[x]["random"] > VS_RANDOM_CEILING) failures.push(`${x} crushes random play ${matrix[x]["random"]}`);
for (const x of NAMES.filter((n) => n.startsWith("always-") || n === "strike-spam")) {
  const best = Math.max(...NAMES.map((y) => 1 - matrix[x][y]));
  if (best < EXPLOIT_FLOOR) failures.push(`${x} has no counter above ${EXPLOIT_FLOOR} (best ${best.toFixed(3)})`);
}
const mirror = matrix["random"]["random"];
if (mirror < 0.45 || mirror > 0.55) failures.push(`seat bias: random mirror ${mirror}`);

console.log(JSON.stringify({
  fights: total,
  avgTurns: +(turns / total).toFixed(2),
  koRate: +(kos / total).toFixed(3),
  namedCombosLandedPerFight: +(combos / total).toFixed(3),
  countersPerFight: +(counters / total).toFixed(3),
  randomMirror: mirror,
  field: Object.fromEntries(Object.entries(field).sort((p, q) => q[1] - p[1])),
  failures,
  matrix,
}, null, 1));
process.exit(failures.length ? 1 : 0);
