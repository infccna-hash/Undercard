// How hard is each house fighter, measured: every fighter at every difficulty
// against a fixed baseline, a fresh fighter with no skills and no style who
// thinks one turn (t1) or two (t2). Both corners, traps on both sides, as in
// the real game. Prints the house fighter's points share.
//
//   node --experimental-strip-types --no-warnings scripts/roster-probe.mts [fights] [tiers] [handles]
//   e.g. scripts/roster-probe.mts 60 1,2,3 coin_flip,the_wall
import { newBoard, outcomeOf, playTurn, type Action, type Board, type Edge, type Side, type Style } from "../src/lib/game/ring.ts";
import { choosePlan, pickTrap, type Brain } from "../src/lib/game/ring-ai.ts";
import { HOUSE_FIGHTING_STYLE, houseBrain, type HouseStyle } from "../src/lib/game/bots.ts";

const N = Number(process.argv[2] ?? 40);
const TIERS = (process.argv[3] ?? "1,2,3").split(",").map(Number);

/** Today's house roster: handle, how it thinks, what it carries (supabase/migrations). */
const ROSTER: { handle: string; style: HouseStyle; skills: Edge[] }[] = [
  { handle: "coin_flip", style: "random", skills: ["quick_jab"] },
  { handle: "the_wall", style: "wall", skills: ["iron_guard"] },
  { handle: "haymaker", style: "haymaker", skills: ["heavy_hands"] },
  { handle: "the_liar", style: "liar", skills: ["slippery"] },
  { handle: "clinch_king", style: "clinch", skills: ["clinch_master"] },
  { handle: "mirror_man", style: "mirror", skills: ["thick_skin"] },
  { handle: "counterpunch", style: "counter", skills: ["finisher"] },
  { handle: "old_timer", style: "adaptive", skills: ["ring_general"] },
  { handle: "the_keeper", style: "keeper", skills: [] },
];
const only = process.argv[4]?.split(",");

let seed = 4242;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

function fight(brains: Record<Side, Brain>, edges: Record<Side, readonly Edge[]>) {
  let b: Board = newBoard(140, 140);
  let o = outcomeOf(b);
  const traps: Record<Side, Action | null> = { a: null, b: null };
  while (!o.over) {
    const s = b.toMove, them: Side = s === "a" ? "b" : "a";
    const plan = choosePlan(b, brains[s], edges, rng);
    const preview = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them] });
    const setTrap = !preview.outcome.over ? pickTrap(preview.after, edges, s) : null;
    const t = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them], setTrap });
    traps[them] = null;
    if (setTrap) traps[s] = setTrap;
    b = t.after;
    o = t.outcome;
  }
  return o.winner;
}

function share(house: Brain, houseEdges: Edge[], base: Brain) {
  let pts = 0;
  for (let i = 0; i < N; i++) {
    const hs: Side = i % 2 === 0 ? "b" : "a"; // house answers half the time, opens half
    const bs: Side = hs === "a" ? "b" : "a";
    const w = fight({ [hs]: house, [bs]: base } as Record<Side, Brain>, { [hs]: houseEdges, [bs]: [] } as Record<Side, Edge[]>);
    pts += w === hs ? 1 : w === null ? 0.5 : 0;
  }
  return pts / N;
}

const t1: Brain = { depth: 1, noise: 3 };
const t2: Brain = { depth: 2, noise: 3 };
const pct = (x: number) => `${(x * 100).toFixed(0)}%`.padStart(4);
const t0 = Date.now();
for (const f of ROSTER) {
  if (only && !only.includes(f.handle)) continue;
  const style = HOUSE_FIGHTING_STYLE[f.style] as Style | undefined;
  const edges: Edge[] = [...f.skills, ...(style ? [style] : [])];
  const cells = TIERS.map((tier) => {
    const brain = houseBrain(f.style, tier);
    return `${tier}★ vs t1 ${pct(share(brain, edges, t1))}  vs t2 ${pct(share(brain, edges, t2))}`;
  });
  console.log(`${f.handle.padEnd(13)} ${cells.join("   |   ")}`);
}
console.log(`\n${N} fights per cell, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
