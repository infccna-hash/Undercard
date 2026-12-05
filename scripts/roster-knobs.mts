/**
 * When wobble alone can't put a fighter in band, turn the next knobs, cheapest
 * first and in the order the player can see them: wobble, then the skill they
 * carry, then how hard they lean on their habit. Depth is never turned here:
 * a fighter who only reaches the band by thinking further reads as cheating.
 * The gym's fighting style stays: it is the gym. Seeds here are never the
 * gate's, so a setting found here is checked on a fresh sample.
 *
 *   node --experimental-strip-types --no-warnings scripts/roster-knobs.mts [fights] handle[,handle]
 */
import { SKILLS, type Skill } from "../src/lib/game/ring.ts";
import { BASELINE, GYM_FIGHTERS, bandOf } from "../src/lib/game/gyms.ts";
import { reseed, share } from "./roster-lib.mts";

const N = Number(process.argv[2] ?? 150);
const handles = (process.argv[3] ?? "").split(",").filter(Boolean);
const NOISES = [1, 1.5, 2, 3, 5, 8, 12, 18, 24]; // never below MIN_NOISE: a fighter with no wobble is a script
const LEAN = [1, 0.5, 0];

for (const f of GYM_FIGHTERS.filter((x) => handles.includes(x.handle))) {
  const [lo, hi] = bandOf(f);
  const mid = (lo + hi) / 2;
  const skills: Skill[] = [f.skill, ...SKILLS.filter((s) => s !== f.skill)];
  const found: { cost: number; skill: Skill; lean: number; noise: number; s: number }[] = [];
  for (const [li, lean] of LEAN.entries()) {
    for (const [si, skill] of skills.entries()) {
      const style = Object.fromEntries(Object.entries(f.brain.style ?? {}).map(([k, v]) => [k, (v as number) * lean]));
      for (const noise of NOISES) {
        reseed(9000 + si * 100 + noise * 3 + li);
        const s = share({ ...f, skill, brain: { depth: 1, noise, style } }, BASELINE, N);
        if (s >= lo + 0.02 && s <= hi - 0.02) found.push({ cost: (si > 0 ? 1 : 0) + li * 2, skill, lean, noise, s });
      }
    }
    if (found.length) break; // don't lean less if some skill already fits
  }
  found.sort((p, q) => p.cost - q.cost || Math.abs(p.s - mid) - Math.abs(q.s - mid));
  console.log(`\n${f.handle} band ${(lo * 100).toFixed(0)}–${(hi * 100).toFixed(0)}% (now ${f.skill}, depth ${f.brain.depth})`);
  if (!found.length) console.log("  nothing at depth 1 fits: rethink this fighter (name, rung or habit)");
  for (const c of found.slice(0, 4)) console.log(`  skill ${c.skill.padEnd(14)} lean ${c.lean}  noise ${String(c.noise).padEnd(3)} -> ${(c.s * 100).toFixed(1)}%`);
}
