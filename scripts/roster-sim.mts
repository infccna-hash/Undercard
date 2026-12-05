/**
 * The roster gate: every gym fighter against the fixed baseline (a fresh
 * fighter, no skills, no style, thinks one turn), both corners, traps on.
 * Fails if a fighter lands outside its band, or is clearly weaker than the
 * rung before it in its gym, or a head is clearly weaker than the head before.
 *
 *   node --experimental-strip-types --no-warnings scripts/roster-sim.mts [fights] [gym|all] [t2-fights] [--self-test]
 *
 * --self-test runs two planted fighters that cannot be in band (one playing
 * flat out at rung 1, one playing at random at rung 2) through the same checks
 * IN ADDITION to the real roster, and prints both verdicts. The plants are
 * judged on their own: they must be flagged, and they never count against
 * the roster.
 *
 * Every fighter must also wobble at least MIN_NOISE (gyms.ts): with none, it
 * plays one fixed script that a player solves once. And no habit may weigh
 * more than MAX_HABIT on one action: past that the brain just repeats it.
 *
 * Exit codes: 0 roster passes · 1 roster fails · 2 the gate itself is broken
 * (a plant got through, or nothing ran) or the arguments are wrong.
 *
 * Two seeds per fighter: each fighter is measured on two independent seeds
 * derived from its handle (N fights each), and judged on the pooled 2N. The
 * tuning tools (roster-tune, roster-knobs) draw from other seeds, so a
 * fighter is never tuned on the very sample that judges it. Each half is
 * printed, so a fighter that only fits on one seed shows.
 *
 * "Clearly weaker": a pair is out of order only when the gap exceeds 1.96
 * standard errors of the difference (about 3.1 points at 1,000 fights each).
 * A smaller inversion is printed as "too close to call", not failed: the true
 * gap may be zero. Bands are checked on the pooled share as measured. On a
 * miss, change the fighter (gyms.ts), never the baseline or the band.
 */
import { BASELINE, GYMS, GYM_FIGHTERS, HEAD, MAX_HABIT, MIN_NOISE, bandOf, isGymKey, type GymFighter, type GymKey } from "../src/lib/game/gyms.ts";
import { reseed, share } from "./roster-lib.mts";

/** Each fighter gets its own seeds from its handle, so retuning one fighter never shifts another's numbers. */
const seedOf = (h: string) => [...h].reduce((a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const SEED_B = 0x5bd1e995, SEED_T2 = 0x9e3779b9;

/** Standard error of a points share measured over n fights. */
const se = (p: number, n: number) => Math.sqrt(Math.max(p * (1 - p), 1e-4) / n);
/** Is `s` (over n) clearly below `prev` (over m)? Beyond 1.96 standard errors of the gap. */
const clearlyBelow = (s: number, n: number, prev: number, m: number) => prev - s > 1.96 * Math.hypot(se(s, n), se(prev, m));
const closeCalls: string[] = [];

const SELF_TEST = process.argv.includes("--self-test");
const args = process.argv.slice(2).filter((a) => a !== "--self-test");
const N = Number(args[0] ?? 500);
const which = args[1] ?? "all";
const N2 = Number(args[2] ?? Math.round(N * 0.4));
if (which !== "all" && !isGymKey(which)) {
  console.error(`unknown gym "${which}": use all or ${GYMS.map((g) => g.key).join(", ")}`);
  process.exit(2);
}

const PLANTED: GymFighter[] = [
  { handle: "plant_flat_out", name: "Planted: flat out", gym: "glasgow", rung: 1, skill: "heavy_hands", brain: { depth: 1, noise: MIN_NOISE } },
  { handle: "plant_random", name: "Planted: at random", gym: "glasgow", rung: 2, skill: "quick_jab", brain: { depth: 1, noise: 1000 } },
];

const pct = (v: number) => (Number.isNaN(v) ? "  - " : `${(v * 100).toFixed(1)}%`.padStart(6));
const t0 = Date.now();
let fights = 0;

/** Measures one gym's fighters in rung order; returns what failed and what was measured. */
function judge(gym: GymKey, fighters: readonly GymFighter[], twoTurn: number) {
  const failures: string[] = [];
  const measured = new Map<string, number>();
  let prev: { name: string; s: number } | null = null;
  const n = 2 * N;
  for (const x of fighters.filter((y) => y.gym === gym).sort((p, q) => p.rung - q.rung)) {
    const [lo, hi] = bandOf(x);
    reseed(seedOf(x.handle));
    const sa = share(x, BASELINE, N);
    reseed(seedOf(x.handle) ^ SEED_B);
    const sb = share(x, BASELINE, N);
    const s = (sa + sb) / 2;
    reseed(seedOf(x.handle) ^ SEED_T2);
    const s2 = share(x, { depth: 2, noise: 3 }, twoTurn);
    fights += n + Math.max(0, twoTurn);
    measured.set(x.handle, s);
    const rung = x.rung === HEAD ? "H" : String(x.rung);
    const verdict = s < lo ? "LOW" : s > hi ? "HIGH" : "ok";
    console.log(`${rung}  ${x.name.padEnd(26)} ${pct(s)}  (${pct(sa).trim()} / ${pct(sb).trim()})  band ${pct(lo)}–${pct(hi)}  ${verdict.padEnd(4)}  two-turn ${pct(s2)}  d${x.brain.depth} w${x.brain.noise}`);
    if (!(x.brain.noise >= MIN_NOISE)) failures.push(`${x.name} (${gym} ${rung}) has wobble ${x.brain.noise}, below ${MIN_NOISE}: it would play the same fight every time`);
    const heavy = Object.entries(x.brain.style ?? {}).find(([, w]) => (w as number) > MAX_HABIT);
    if (heavy) failures.push(`${x.name} (${gym} ${rung}) leans ${heavy[1]} on ${heavy[0]}, above ${MAX_HABIT}: past that the habit breaks the brain`);
    if (verdict !== "ok") failures.push(`${x.name} (${gym} ${rung}) is ${pct(s).trim()}, outside ${pct(lo).trim()}–${pct(hi).trim()}`);
    if (prev && s < prev.s) {
      if (clearlyBelow(s, n, prev.s, n)) failures.push(`${x.name} (${pct(s).trim()}) is clearly weaker than ${prev.name} (${pct(prev.s).trim()})`);
      else closeCalls.push(`${x.name} (${pct(s).trim()}) vs ${prev.name} (${pct(prev.s).trim()})`);
    }
    prev = { name: x.name, s };
  }
  return { failures, measured };
}

// The real roster.
const failures: string[] = [];
const measured = new Map<string, number>();
for (const g of GYMS) {
  if (which !== "all" && which !== g.key) continue;
  console.log(`\n== ${g.city}: ${g.name} (${g.fights}) ==`);
  const r = judge(g.key, GYM_FIGHTERS, N2);
  failures.push(...r.failures);
  r.measured.forEach((v, k) => measured.set(k, v));
}
if (which === "all") {
  const heads = GYMS.map((g) => GYM_FIGHTERS.find((x) => x.gym === g.key && x.rung === HEAD)!);
  for (let i = 1; i < heads.length; i++) {
    const a = measured.get(heads[i - 1].handle)!, b = measured.get(heads[i].handle)!;
    if (b < a) {
      if (clearlyBelow(b, 2 * N, a, 2 * N)) failures.push(`head ${heads[i].name} (${pct(b).trim()}) is clearly weaker than ${heads[i - 1].name} (${pct(a).trim()})`);
      else closeCalls.push(`head ${heads[i].name} (${pct(b).trim()}) vs ${heads[i - 1].name} (${pct(a).trim()})`);
    }
  }
}
const rosterCount = measured.size;
const inBand = [...measured.entries()].filter(([h, s]) => {
  const [lo, hi] = bandOf(GYM_FIGHTERS.find((x) => x.handle === h)!);
  return s >= lo && s <= hi;
}).length;

// The plants, judged on their own.
let plantsCaught = 0;
if (SELF_TEST) {
  console.log(`\n== Self-test: planted fighters (must be flagged) ==`);
  const p = judge("glasgow", PLANTED, 0);
  plantsCaught = PLANTED.filter((x) => p.failures.some((m) => m.startsWith(x.name))).length;
}

console.log(`\n${fights} fights in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
console.log(`roster ${inBand}/${rosterCount} in band, ${failures.length} failure(s)`);
if (closeCalls.length) console.log(`too close to call (not failed): ${closeCalls.join("; ")}`);
if (SELF_TEST) console.log(`plants flagged ${plantsCaught}/${PLANTED.length}`);

if (rosterCount === 0) {
  console.error("no fighter ran: nothing was tested");
  process.exit(2);
}
if (SELF_TEST && plantsCaught < PLANTED.length) {
  console.log("\nGATE BROKEN: a planted fighter got through");
  process.exit(2);
}
if (failures.length) {
  console.log("\nFAIL");
  for (const m of failures) console.log(` - ${m}`);
  process.exit(1);
}
console.log("\nPASS");
