/**
 * The roster gate: every gym fighter against the fixed baseline (a fresh
 * fighter, no skills, no style, thinks one turn), both corners, traps on.
 * Fails if a fighter lands outside its band, or isn't harder than the rung
 * before it in its gym, or a head isn't harder than the head before.
 *
 *   node --experimental-strip-types --no-warnings scripts/roster-sim.mts [fights] [gym|all] [t2-fights]
 *
 * Gate runs use 500 fights (about ±4 points). A gym alone checks its own order;
 * the head-to-head order across gyms needs "all". On a miss, change the
 * fighter (gyms.ts), never the baseline or the band.
 */
import { BASELINE, GYMS, GYM_FIGHTERS, HEAD, bandOf, isGymKey } from "../src/lib/game/gyms.ts";
import { share } from "./roster-lib.mts";

const N = Number(process.argv[2] ?? 500);
const which = process.argv[3] ?? "all";
const N2 = Number(process.argv[4] ?? Math.round(N * 0.4));
if (which !== "all" && !isGymKey(which)) {
  console.error(`unknown gym "${which}": use all or ${GYMS.map((g) => g.key).join(", ")}`);
  process.exit(2);
}

const pct = (v: number) => (Number.isNaN(v) ? "  - " : `${(v * 100).toFixed(1)}%`.padStart(6));
const failures: string[] = [];
const measured = new Map<string, number>();
const t0 = Date.now();
let fights = 0;

for (const g of GYMS) {
  if (which !== "all" && which !== g.key) continue;
  console.log(`\n== ${g.city}: ${g.name} (${g.fights}) ==`);
  let prev: { name: string; s: number } | null = null;
  for (const x of GYM_FIGHTERS.filter((y) => y.gym === g.key).sort((p, q) => p.rung - q.rung)) {
    const [lo, hi] = bandOf(x);
    const s = share(x, BASELINE, N);
    const s2 = share(x, { depth: 2, noise: 3 }, N2);
    fights += N + Math.max(0, N2);
    measured.set(x.handle, s);
    const rung = x.rung === HEAD ? "H" : String(x.rung);
    const verdict = s < lo ? "LOW" : s > hi ? "HIGH" : "ok";
    console.log(`${rung}  ${x.name.padEnd(26)} ${pct(s)}  band ${pct(lo)}–${pct(hi)}  ${verdict.padEnd(4)}  (two-turn ${pct(s2)})  d${x.brain.depth} w${x.brain.noise}`);
    if (verdict !== "ok") failures.push(`${x.name} (${g.city} ${rung}) is ${pct(s).trim()}, outside ${pct(lo).trim()}–${pct(hi).trim()}`);
    if (prev && s <= prev.s) failures.push(`${x.name} (${pct(s).trim()}) isn't harder than ${prev.name} (${pct(prev.s).trim()})`);
    prev = { name: x.name, s };
  }
}

if (which === "all") {
  const heads = GYMS.map((g) => GYM_FIGHTERS.find((x) => x.gym === g.key && x.rung === HEAD)!);
  for (let i = 1; i < heads.length; i++) {
    const a = measured.get(heads[i - 1].handle)!, b = measured.get(heads[i].handle)!;
    if (b <= a) failures.push(`head ${heads[i].name} (${pct(b).trim()}) isn't harder than ${heads[i - 1].name} (${pct(a).trim()})`);
  }
}

console.log(`\n${fights} fights in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
if (fights === 0) {
  console.error("no fighter ran: nothing was tested");
  process.exit(2);
}
if (failures.length) {
  console.log("\nFAIL");
  for (const m of failures) console.log(` - ${m}`);
  process.exit(1);
}
console.log("\nPASS");
