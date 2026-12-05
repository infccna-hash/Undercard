/** Shared by the roster gate and the tuner: one fight, and a fighter's points share against a brain. */
import { newBoard, outcomeOf, playTurn, type Action, type Board, type Edge, type Side } from "../src/lib/game/ring.ts";
import { choosePlan, pickTrap, type Brain } from "../src/lib/game/ring-ai.ts";
import { gymEdges, type GymFighter } from "../src/lib/game/gyms.ts";

let seed = 777;
export const reseed = (s: number) => { seed = s >>> 0; };
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
export function fight(brains: Record<Side, Brain>, edges: Record<Side, readonly Edge[]>) {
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

/** The fighter's share of points against `base`, opening half the fights. */
export function share(x: Pick<GymFighter, "gym" | "skill" | "brain">, base: Brain, count: number) {
  if (count <= 0) return NaN;
  const edges = gymEdges(x);
  let pts = 0;
  for (let i = 0; i < count; i++) {
    const xs: Side = i % 2 === 0 ? "a" : "b", bs: Side = xs === "a" ? "b" : "a";
    const w = fight({ [xs]: x.brain, [bs]: base } as Record<Side, Brain>, { [xs]: edges, [bs]: [] } as Record<Side, Edge[]>);
    pts += w === xs ? 1 : w === null ? 0.5 : 0;
  }
  return pts / count;
}

