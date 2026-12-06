/**
 * Shared by the Basement gate and its tuner: one Basement fight, set up the way
 * the game sets it up, and a house fighter's points share against a brain.
 *
 * As in fight-service.ts: the player is corner a and moves first; the house is
 * corner b with its skills (HOUSE_SKILLS, the equipped_skills the migrations
 * give it) and its fighting style; both start at 140 (a Basement fight never
 * bruises, and house fighters start unmarked); both set traps, except Coin
 * Flip, who never does; no weekly rule.
 */
import { newBoard, outcomeOf, playTurn, type Action, type Board, type Edge, type Side } from "../src/lib/game/ring.ts";
import { choosePlan, pickTrap, type Brain } from "../src/lib/game/ring-ai.ts";
import { edgesFor } from "../src/lib/game/engine.ts";
import { HOUSE_FIGHTING_STYLE, HOUSE_SKILLS, type HouseStyle } from "../src/lib/game/bots.ts";

let seed = 777;
export const reseed = (s: number) => { seed = s >>> 0; };
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

/** A seed from text (FNV-1a), so each rung's numbers depend on nothing but its own name. */
export const seedOf = (t: string) => [...t].reduce((a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

export function houseEdges(style: HouseStyle): Edge[] {
  return edgesFor(HOUSE_SKILLS[style], null, HOUSE_FIGHTING_STYLE[style] ?? null);
}

function fight(player: Brain, house: Brain, houseEdges: readonly Edge[], houseTraps: boolean): Side | null {
  const edges: Record<Side, readonly Edge[]> = { a: [], b: houseEdges };
  let b: Board = newBoard(140, 140);
  let o = outcomeOf(b);
  const traps: Record<Side, Action | null> = { a: null, b: null };
  while (!o.over) {
    const s = b.toMove, them: Side = s === "a" ? "b" : "a";
    const plan = choosePlan(b, s === "a" ? player : house, edges, rng);
    const preview = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them] });
    const mayTrap = s === "a" || houseTraps;
    const setTrap = mayTrap && !preview.outcome.over ? pickTrap(preview.after, edges, s) : null;
    const t = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them], setTrap });
    traps[them] = null;
    if (setTrap) traps[s] = setTrap;
    b = t.after;
    o = t.outcome;
  }
  return o.winner;
}

/** The house fighter's share of points (win 1, draw 0.5) against `player`, over `count` fights. */
export function houseShare(style: HouseStyle, house: Brain, player: Brain, count: number): number {
  if (count <= 0) return NaN;
  const e = houseEdges(style);
  let pts = 0;
  for (let i = 0; i < count; i++) {
    const w = fight(player, house, e, style !== "random");
    pts += w === "b" ? 1 : w === null ? 0.5 : 0;
  }
  return pts / count;
}
