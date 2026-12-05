/**
 * Finds a wobble that puts each gym fighter in the middle of its band, by
 * bisection: more wobble, weaker fighter. One-turn fighters first; a fighter
 * who is still too weak at no wobble moves to thinking three turns.
 * Suggestions only: copy them into gyms.ts and confirm with the gate, which
 * measures on its own seeds, never these.
 *
 *   node --experimental-strip-types --no-warnings scripts/roster-tune.mts [fights] [handles|gym]
 */
import { GYM_FIGHTERS, BASELINE, MIN_NOISE, bandOf, isGymKey } from "../src/lib/game/gyms.ts";
import { reseed, share } from "./roster-lib.mts";

const N = Number(process.argv[2] ?? 200);
const pick = process.argv[3];
const list = GYM_FIGHTERS.filter((f) => !pick || (isGymKey(pick) ? f.gym === pick : pick.split(",").includes(f.handle)));

function tune(f: (typeof GYM_FIGHTERS)[number], depth: number, n: number) {
  const [lo, hi] = bandOf(f);
  const target = (lo + hi) / 2;
  const at = (noise: number) => { reseed(1000 + Math.round(noise * 100)); return share({ ...f, brain: { ...f.brain, depth, noise } }, BASELINE, n); };
  let a = MIN_NOISE, b = depth === 1 ? 24 : 40;
  const s0 = at(a);
  if (s0 < lo) return { depth, noise: MIN_NOISE, share: s0, ok: false };
  for (let i = 0; i < 7; i++) {
    const m = (a + b) / 2;
    if (at(m) > target) a = m; else b = m;
  }
  const noise = Math.round(((a + b) / 2) * 2) / 2;
  const s = at(noise);
  return { depth, noise, share: s, ok: s >= lo && s <= hi };
}

for (const f of list) {
  const [lo, hi] = bandOf(f);
  let r = tune(f, 1, N);
  if (!r.ok && r.noise === MIN_NOISE) r = tune(f, 3, Math.max(40, Math.round(N / 4)));
  console.log(`${f.handle.padEnd(16)} band ${(lo * 100).toFixed(0)}–${(hi * 100).toFixed(0)}%  -> depth ${r.depth} noise ${r.noise}  (${(r.share * 100).toFixed(1)}%)${r.ok ? "" : "  MISS"}`);
}
