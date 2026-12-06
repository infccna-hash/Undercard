/**
 * The Basement gate: every house fighter at every star, and the championship,
 * against the fixed baseline (a fresh fighter who thinks one turn, BASELINE in
 * bots.ts), set up as the game sets it up (basement-lib.mts). Fails if a rung
 * lands outside its band (HOUSE_BANDS), or is clearly weaker than the rung it
 * must beat:
 *
 *   - within a star, each stage against the stage before it (Coin Flip .. Old Timer);
 *   - for each fighter, each star against the star before it (the Keeper too);
 *   - the championship against the Keeper's three stars.
 *
 *   node --experimental-strip-types --no-warnings scripts/basement-gate.mts [fights] [style,...|all] [--self-test] [--jobs=N]
 *
 * Two seeds per rung, each derived from the rung's name, `fights` fights each,
 * judged on the pooled 2N. The tuner (basement-tune.mts) draws from other
 * seeds, so a rung is never tuned on the sample that judges it. Each half is
 * printed, so a rung that only fits on one seed shows.
 *
 * "Clearly weaker": beyond 1.96 standard errors of the gap. A smaller
 * inversion is printed as "too close to call" (WATCH), not failed: the true
 * gap may be zero. On a miss, change the fighter (HOUSE_LADDER: wobble, then
 * habit; never depth), never the baseline or the band.
 *
 * --self-test also runs planted rungs that cannot pass (one star of the Wall
 * playing flat out, three stars of Old Timer playing at random, one star of
 * the Wall leaning past MAX_HABIT) through the same checks. Plants are judged
 * on their own and never count against the ladder; each must be flagged.
 *
 * A known miss goes in KNOWN below, with why and the fix. A rung that misses
 * and is not listed fails; a listed rung that no longer misses also fails
 * (the list is stale).
 *
 * Two- and three-star fights look three turns ahead and cost about 2 s each on
 * one core, so the rungs run in parallel (--jobs, default: cores - 1).
 *
 * Exit codes: 0 ladder passes · 1 ladder fails · 2 the gate itself is broken
 * (a plant got through, or nothing ran) or the arguments are wrong.
 */
import { fork } from "node:child_process";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import {
  BASELINE,
  CHAMPION_BRAIN,
  CHAMPION_TIER,
  HOUSE_LADDER,
  HOUSE_STYLES,
  MAX_HABIT,
  MAX_TIER,
  MIN_NOISE,
  houseBandOf,
  isHouseStyle,
  type HouseStyle,
} from "../src/lib/game/bots.ts";
import type { Brain } from "../src/lib/game/ring-ai.ts";
import { houseShare, reseed, seedOf } from "./basement-lib.mts";

// ---------------------------------------------------------------------------
// Worker: one half of one rung, printed as JSON.
// ---------------------------------------------------------------------------
if (process.argv[2] === "--worker") {
  const { style, brain, seed, n } = JSON.parse(process.argv[3]) as { style: HouseStyle; brain: Brain; seed: string; n: number };
  reseed(seedOf(seed));
  process.stdout.write(JSON.stringify({ s: houseShare(style, brain, BASELINE, n) }));
  process.exit(0);
}

interface Rung {
  key: string; // "haymaker:2", "keeper:4" for the championship
  label: string;
  style: HouseStyle;
  tier: number;
  brain: Brain;
  plant?: boolean;
}

/**
 * Known misses: rung key -> why, and the fix. A listed rung is reported, not
 * failed, and the order checks step over it (the next stage is compared with
 * the stage before it).
 */
const KNOWN: Record<string, { why: string; fix: string }> = {
  "haymaker:2": {
    why: "heavy_hands + brawler keep him at ~60-75% three turns deep even at wobble 35-45 (40 fights a setting, 6 Dec 2026); wobble alone can't bring him to 35-50%",
    fix: "Yassine's call, in a migration: a lighter skill than heavy_hands for Haymaker, or move him later in house_order",
  },
  "haymaker:3": {
    why: "as two stars: ~68-75% at wobble 28-38, above 50-65%",
    fix: "the same migration as two stars",
  },
};

const STAGES = HOUSE_STYLES.filter((s) => s !== "keeper");
const NAMES: Record<HouseStyle, string> = {
  random: "Coin Flip", wall: "The Wall", haymaker: "Haymaker", liar: "The Liar", clinch: "Clinch King",
  mirror: "Mirror Man", counter: "Counterpunch", adaptive: "Old Timer", keeper: "The Keeper",
};
const stars = (t: number) => (t >= CHAMPION_TIER ? "champ" : "*".repeat(t));

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------
const flags = process.argv.slice(2).filter((a) => a.startsWith("--"));
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const SELF_TEST = flags.includes("--self-test");
const jobsFlag = flags.find((f) => f.startsWith("--jobs="));
const JOBS = jobsFlag ? Number(jobsFlag.slice(7)) : Math.max(1, availableParallelism() - 1);
const N = Number(args[0] ?? 200);
const which = (args[1] ?? "all").split(",");
const unknownFlag = flags.find((f) => f !== "--self-test" && !f.startsWith("--jobs="));
if (unknownFlag || !(N > 0) || !(JOBS >= 1) || !which.every((w) => w === "all" || isHouseStyle(w))) {
  console.error(`usage: basement-gate.mts [fights > 0] [all | ${HOUSE_STYLES.join(",")}] [--self-test] [--jobs=N]`);
  process.exit(2);
}
const wanted = (s: HouseStyle) => which.includes("all") || which.includes(s);

const rungs: Rung[] = [];
for (const style of HOUSE_STYLES) {
  if (!wanted(style)) continue;
  for (let tier = 1; tier <= MAX_TIER; tier++) {
    rungs.push({ key: `${style}:${tier}`, label: `${NAMES[style]} ${stars(tier)}`, style, tier, brain: HOUSE_LADDER[style][tier - 1] });
  }
  if (style === "keeper") rungs.push({ key: `keeper:${CHAMPION_TIER}`, label: "Championship", style, tier: CHAMPION_TIER, brain: CHAMPION_BRAIN });
}
const PLANTS: Rung[] = [
  // Not Coin Flip: he never sets a trap, and flat out he still only took 15.0% (60 fights), on his band's edge.
  { key: "wall:1", label: "Planted: The Wall * flat out", style: "wall", tier: 1, brain: { depth: 1, noise: MIN_NOISE }, plant: true },
  { key: "adaptive:3", label: "Planted: Old Timer *** at random", style: "adaptive", tier: 3, brain: { depth: 1, noise: 1000 }, plant: true },
  { key: "wall:1", label: "Planted: The Wall * past the habit cap", style: "wall", tier: 1, brain: { depth: 1, noise: 8, style: { block: MAX_HABIT + 3 } }, plant: true },
];

// ---------------------------------------------------------------------------
// Measure: every half of every rung, in parallel, longest first.
// ---------------------------------------------------------------------------
const self = fileURLToPath(import.meta.url);
const all = [...rungs, ...(SELF_TEST ? PLANTS : [])];
const halves = all.flatMap((r) => (["a", "b"] as const).map((h) => ({ r, h, seed: `gate:${h}:${r.key}${r.plant ? `:plant:${r.label}` : ""}` })));
halves.sort((x, y) => y.r.brain.depth * (1 + y.r.brain.noise) - x.r.brain.depth * (1 + x.r.brain.noise));
const got = new Map<string, number>();
const t0 = Date.now();

function run(job: (typeof halves)[number]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = fork(self, ["--worker", JSON.stringify({ style: job.r.style, brain: job.r.brain, seed: job.seed, n: N })], {
      execArgv: process.execArgv,
      stdio: ["ignore", "pipe", "inherit", "ipc"],
    });
    let out = "";
    child.stdout!.on("data", (d) => (out += d));
    child.on("exit", (code) => {
      if (code !== 0) return reject(new Error(`${job.r.label} (${job.h}) exited ${code}`));
      got.set(`${job.r.label}|${job.h}`, (JSON.parse(out) as { s: number }).s);
      process.stderr.write(".");
      resolve();
    });
  });
}
try {
  const queue = [...halves];
  await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, async () => {
    while (queue.length) await run(queue.shift()!);
  }));
} catch (e) {
  console.error(`\n${(e as Error).message}: nothing judged`);
  process.exit(2);
}
process.stderr.write("\n");

// ---------------------------------------------------------------------------
// Judge
// ---------------------------------------------------------------------------
const n = 2 * N;
const se = (p: number) => Math.sqrt(Math.max(p * (1 - p), 1e-4) / n);
const clearlyBelow = (s: number, prev: number) => prev - s > 1.96 * Math.hypot(se(s), se(prev));
const pct = (v: number) => `${(v * 100).toFixed(1)}%`.padStart(6);
const shareOf = (r: Rung) => ((got.get(`${r.label}|a`) ?? NaN) + (got.get(`${r.label}|b`) ?? NaN)) / 2;

interface Verdict { failures: { key: string; msg: string }[]; misses: Set<string>; closeCalls: string[] }

function judge(list: Rung[], against: Rung[]): Verdict {
  const v: Verdict = { failures: [], misses: new Set(), closeCalls: [] };
  const miss = (r: Rung, why: string) => { v.failures.push({ key: r.key, msg: `${r.label}: ${why}` }); v.misses.add(r.key); };
  const find = (style: HouseStyle, tier: number) => against.find((x) => x.style === style && x.tier === tier);
  for (const r of list) {
    const s = shareOf(r);
    const [lo, hi] = houseBandOf(r.style, r.tier);
    const band = s < lo ? "LOW" : s > hi ? "HIGH" : "ok";
    const half = `(${pct(got.get(`${r.label}|a`)!).trim()} / ${pct(got.get(`${r.label}|b`)!).trim()})`;
    const habit = Object.entries(r.brain.style ?? {}).map(([a, w]) => `${a} ${w}`).join(", ");
    console.log(`${r.label.padEnd(36)} ${pct(s)} ${half.padEnd(17)} band ${pct(lo)}–${pct(hi)}  ${band.padEnd(4)}  d${r.brain.depth} w${r.brain.noise}${habit ? `  ${habit}` : ""}`);
    if (!(r.brain.noise >= MIN_NOISE)) miss(r, `wobble ${r.brain.noise}, below ${MIN_NOISE}: it would play the same fight every time`);
    const heavy = Object.entries(r.brain.style ?? {}).find(([, w]) => Math.abs(w as number) > MAX_HABIT);
    if (heavy) miss(r, `leans ${heavy[1]} on ${heavy[0]}, beyond ${MAX_HABIT}: past that the habit breaks the brain`);
    if (band !== "ok") miss(r, `${pct(s).trim()}, outside ${pct(lo).trim()}–${pct(hi).trim()}`);
    // What this rung must not be clearly weaker than.
    const below: (Rung | undefined)[] = [];
    if (r.tier >= 2) below.push(find(r.style, r.tier - 1));
    if (r.tier <= MAX_TIER && r.style !== "keeper") {
      let i = STAGES.indexOf(r.style) - 1;
      while (i > 0 && !r.plant && `${STAGES[i]}:${r.tier}` in KNOWN) i--; // step over a known miss
      if (i >= 0) below.push(find(STAGES[i], r.tier));
    }
    for (const p of below) {
      if (!p || p === r) continue;
      const ps = shareOf(p);
      if (s >= ps) continue;
      if (clearlyBelow(s, ps)) miss(r, `${pct(s).trim()} is clearly weaker than ${p.label} (${pct(ps).trim()})`);
      else v.closeCalls.push(`${r.label} (${pct(s).trim()}) vs ${p.label} (${pct(ps).trim()})`);
    }
  }
  return v;
}

console.log(`\nBasement ladder vs BASELINE (d${BASELINE.depth} w${BASELINE.noise}), player moves first, ${N} x 2 fights a rung`);
const ladder = judge(rungs, rungs);
const failures = ladder.failures.filter((f) => !(f.key in KNOWN)).map((f) => f.msg);
const known: string[] = [];
for (const [k, { why, fix }] of Object.entries(KNOWN)) {
  if (!rungs.some((r) => r.key === k)) continue; // not measured this run
  if (ladder.misses.has(k)) known.push(`${k}: ${why} (fix: ${fix})`);
  else failures.push(`KNOWN lists ${k}, but it passes now: take it off the list`);
}

let plantsCaught = 0;
if (SELF_TEST) {
  console.log(`\n== Self-test: planted rungs (each must be flagged) ==`);
  const p = judge(PLANTS, rungs); // each plant is compared with the real rungs below it, never with another plant
  plantsCaught = PLANTS.filter((x) => p.failures.some((f) => f.msg.startsWith(`${x.label}:`))).length;
}

console.log(`\n${halves.length * N} fights in ${((Date.now() - t0) / 1000).toFixed(0)}s on ${JOBS} job(s)`);
console.log(`ladder ${rungs.length - ladder.misses.size}/${rungs.length} rungs clean, ${failures.length} failure(s)`);
if (known.length) console.log(`known (listed, not failed): ${known.join("; ")}`);
if (ladder.closeCalls.length) console.log(`too close to call (WATCH, not failed): ${ladder.closeCalls.join("; ")}`);
if (SELF_TEST) console.log(`plants flagged ${plantsCaught}/${PLANTS.length}`);

if (rungs.length === 0) {
  console.error("no rung ran: nothing was tested");
  process.exit(2);
}
if (SELF_TEST && plantsCaught < PLANTS.length) {
  console.log("\nGATE BROKEN: a planted rung got through");
  process.exit(2);
}
if (failures.length) {
  console.log("\nFAIL");
  for (const m of failures) console.log(` - ${m}`);
  process.exit(1);
}
console.log("\nPASS");
