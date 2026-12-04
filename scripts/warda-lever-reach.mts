// Le coût est falsifié : on cherche maintenant le MÉCANISME.
// Variante A : reach 3 -> 2  (est-ce la portée qui gagne ?)
// Variante B : damage 6 -> 4 (est-ce la valeur du coup ?)
// Référence : la config actuelle, même seed, même run.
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

const N = Number(process.argv[2] ?? 120);
const VARIANTS: [string, Partial<typeof ACTION_INFO.long_jab>][] = [
  ["AUCUN CHANGEMENT (reach 3, cost 3, dmg 6)", {}],
  ["A: reach 2", { reach: 2 }],
  ["B: dmg 4", { damage: 4 }],
];
const t0 = Date.now();
for (const [name, patch] of VARIANTS) {
  ACTION_INFO.long_jab = { ...ACTION_INFO.long_jab, reach: 3, damage: 6, cost: 3, ...patch };
  const ex: Edge[] = ["outfighter"];
  console.log(`\n${name}  ${JSON.stringify(ACTION_INFO.long_jab)}`);
  console.log(`  vs wrestler        ${matchup(N, ex, ["wrestler"])}`);
  console.log(`  vs counterpuncher  ${matchup(N, ex, ["counterpuncher"])}`);
}
console.log(`\n${(((Date.now() - t0) / 1000) | 0)} s · ${N} combats/duel`);
