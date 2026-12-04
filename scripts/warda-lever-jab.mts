// Levier 1 : le coût du long jab. On mute MOVES au runtime — src/ n'est pas touché.
// 200 combats par duel, profondeur 3, trois variantes de coût.
import { ACTION_INFO, newBoard, outcomeOf, playTurn, type Action, type Board, type Edge, type Side } from "../src/lib/game/ring.ts";
import { choosePlan, pickTrap } from "../src/lib/game/ring-ai.ts";

let seed = 97531;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const think3 = { depth: 3, noise: 3 };
const move = (b: Board, e: Record<Side, readonly Edge[]>) => choosePlan(b, think3 as never, e, rng);

function fight(edges: Record<Side, readonly Edge[]>) {
  let b = newBoard(100, 100);
  let o = outcomeOf(b);
  const traps: Record<Side, Action | null> = { a: null, b: null };
  while (!o.over) {
    const s = b.toMove;
    const them: Side = s === "a" ? "b" : "a";
    const plan = move(b, edges);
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

function matchup(count: number, ex: Edge[], ey: Edge[]) {
  let pts = 0;
  for (let i = 0; i < count; i++) {
    const xFirst = i % 2 === 0;
    const w = xFirst ? fight({ a: ex, b: ey }) : fight({ a: ey, b: ex });
    pts += w === null ? 0.5 : w === (xFirst ? "a" : "b") ? 1 : 0;
  }
  const p = pts / count, se = Math.sqrt((p * (1 - p)) / count);
  return `${(p * 100).toFixed(1)}% [${((p - 1.96 * se) * 100).toFixed(1)}, ${((p + 1.96 * se) * 100).toFixed(1)}]`;
}

const N = Number(process.argv[2] ?? 200);
const t0 = Date.now();
for (const cost of [3, 4, 5]) {
  ACTION_INFO.long_jab = { ...ACTION_INFO.long_jab, cost };
  const ex: Edge[] = ["outfighter"];
  console.log(`\nlong_jab cost=${cost} (outfighter = ${JSON.stringify(ACTION_INFO.long_jab)})`);
  console.log(`  vs wrestler        ${matchup(N, ex, ["wrestler"])}`);
  console.log(`  vs counterpuncher  ${matchup(N, ex, ["counterpuncher"])}`);
}
console.log(`\n${(((Date.now() - t0) / 1000) | 0)} s · ${N} combats/duel`);
