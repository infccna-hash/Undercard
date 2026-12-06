/**
 * Try brains for one Basement rung on tuning seeds (never the gate's seeds),
 * so a rung is never tuned on the sample that judges it.
 *
 *   node --experimental-strip-types --no-warnings scripts/basement-tune.mts <style> <fights> '<brain json>' ['<brain json>' ...]
 *
 * Prints the house share against the one-turn baseline for each brain, with
 * its standard error. Knobs, in order: wobble (>= 1), then skill, then habit
 * (<= 5 on any action). Never depth: depth is what a star means.
 */
import { BASELINE } from "../src/lib/game/bots.ts";
import { isHouseStyle, type HouseStyle } from "../src/lib/game/bots.ts";
import type { Brain } from "../src/lib/game/ring-ai.ts";
import { houseShare, reseed, seedOf } from "./basement-lib.mts";

const [style, n, ...brains] = process.argv.slice(2);
if (!isHouseStyle(style) || !(Number(n) > 0) || !brains.length) {
  console.error("usage: basement-tune.mts <style> <fights> '<brain json>' ...");
  process.exit(2);
}
for (const [i, json] of brains.entries()) {
  const brain = JSON.parse(json) as Brain;
  reseed(seedOf(`tune:${style}:${i}:${json}`));
  const t0 = Date.now();
  const s = houseShare(style as HouseStyle, brain, BASELINE, Number(n));
  const se = Math.sqrt(Math.max(s * (1 - s), 1e-4) / Number(n));
  console.log(`${style.padEnd(9)} ${json.padEnd(48)} ${(s * 100).toFixed(1).padStart(5)}% ± ${(se * 100).toFixed(1)}  (${((Date.now() - t0) / Number(n)).toFixed(0)} ms/fight)`);
}
