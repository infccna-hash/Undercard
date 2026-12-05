// One piece of gear against nothing, equal players, both seats. Quick enough to
// tune a weapon before the full sim:
//   node --experimental-strip-types --no-warnings scripts/gear-probe.mts stick 60 20
import { newBoard, outcomeOf, playTurn, type Edge, type Side } from "../src/lib/game/ring.ts";
import { choosePlan, type Brain } from "../src/lib/game/ring-ai.ts";

const gear = (process.argv[2] ?? "stick") as Edge;
const n1 = Number(process.argv[3] ?? 60);
const n2 = Number(process.argv[4] ?? 20);
let seed = 1234;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

function share(brain: Brain, count: number) {
  let pts = 0;
  for (let i = 0; i < count; i++) {
    const gearSide: Side = i % 2 === 0 ? "a" : "b";
    const edges: Record<Side, Edge[]> = { a: gearSide === "a" ? [gear] : [], b: gearSide === "b" ? [gear] : [] };
    let b = newBoard(140, 140);
    let o = outcomeOf(b);
    while (!o.over) {
      const s = b.toMove, t: Side = s === "a" ? "b" : "a";
      const t2 = playTurn(b, choosePlan(b, brain, edges, rng), edges[s], edges[t]);
      b = t2.after; o = t2.outcome;
    }
    pts += o.winner === gearSide ? 1 : o.winner === null ? 0.5 : 0;
  }
  return pts / count;
}

const s1 = share({ depth: 1, noise: 3 }, n1);
const s2 = share({ depth: 2, noise: 3 }, n2);
console.log(`${gear}: 1-turn ${(s1 * 100).toFixed(1)}%  2-turn ${(s2 * 100).toFixed(1)}%  blended ${(((s1 * 2 + s2) / 3) * 100).toFixed(1)}%`);
