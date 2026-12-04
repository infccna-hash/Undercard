// How winnable is the Basement? A player who thinks N turns, as the challenger
// (moves first), against every house fighter and tier, at full health and bruised.
import { newBoard, outcomeOf, playTurn, type Action, type Board, type Edge, type Side } from "../src/lib/game/ring.ts";
import { choosePlan, pickTrap, type Brain } from "../src/lib/game/ring-ai.ts";
import { houseBrain, HOUSE_STYLES } from "../src/lib/game/bots.ts";

let seed = 777;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const N = Number(process.argv[2] ?? 40);
const edges: Record<Side, readonly Edge[]> = { a: [], b: [] };

function fight(player: Brain, house: Brain, hpA: number) {
  let b: Board = newBoard(hpA, 140);
  let o = outcomeOf(b);
  const traps: Record<Side, Action | null> = { a: null, b: null };
  while (!o.over) {
    const s = b.toMove, them: Side = s === "a" ? "b" : "a";
    const plan = choosePlan(b, s === "a" ? player : house, edges, rng);
    const preview = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them] });
    const setTrap = !preview.outcome.over ? pickTrap(preview.after, edges, s) : null;
    const t = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them], setTrap });
    traps[them] = null; if (setTrap) traps[s] = setTrap;
    b = t.after; o = t.outcome;
  }
  return o.winner === "a" ? 1 : o.winner === null ? 0.5 : 0;
}

const players: [string, Brain][] = [["thinks 1", { depth: 1, noise: 3 }]];
const pct = (x: number) => `${Math.round(x * 100)}%`.padStart(5);
for (const hp of [140, 84]) {
  console.log(`\nplayer HP ${hp} vs house 140   (${N} fights per cell, player moves first)`);
  console.log("fighter".padEnd(10) + players.map(([n]) => ["T1", "T2", "T3"].map((t) => `${n} ${t}`.padStart(12)).join("")).join(""));
  for (const style of HOUSE_STYLES.filter((s) => s !== "keeper")) {
    let row = style.padEnd(10);
    for (const [, p] of players) for (const tier of [1, 2, 3]) {
      let pts = 0; for (let i = 0; i < N; i++) pts += fight(p, houseBrain(style, tier), hp);
      row += pct(pts / N).padStart(12);
    }
    console.log(row);
  }
}
