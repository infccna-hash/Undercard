// Le throw à distance = entrée en clinch (pas de dégât), le throw de près inchangé.
// Étape 1 : 400 combats/duel profondeur 1 (comparable aux chiffres de Yassine).
// Étape 2 : 300 combats/duel profondeur 3 sur les trois duels décisifs.
import { newBoard, outcomeOf, playTurn, type Action, type Board, type Edge, type Side, type Style } from "../src/lib/game/ring.ts";
import { choosePlan, pickTrap } from "../src/lib/game/ring-ai.ts";

let seed = 13572468;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const brain = (depth: number) => ({ depth, noise: 3 });
const use: Record<string, number> = {};

function fight(b1: ReturnType<typeof brain>, b2: ReturnType<typeof brain>, edges: Record<Side, readonly Edge[]>) {
  let b = newBoard(100, 100);
  let o = outcomeOf(b);
  const traps: Record<Side, Action | null> = { a: null, b: null };
  while (!o.over) {
    const s = b.toMove;
    const them: Side = s === "a" ? "b" : "a";
    const p = s === "a" ? b1 : b2;
    const plan = choosePlan(b, p as never, edges, rng);
    for (const a of plan) use[a] = (use[a] ?? 0) + 1;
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

function matchup(n: number, depth: number, ex: Edge[], ey: Edge[]) {
  const x = brain(depth);
  let pts = 0;
  for (let i = 0; i < n; i++) {
    const xFirst = i % 2 === 0;
    const w = xFirst ? fight(x, x, { a: ex, b: ey }) : fight(x, x, { a: ey, b: ex });
    pts += w === null ? 0.5 : w === (xFirst ? "a" : "b") ? 1 : 0;
  }
  const p = pts / n, se = Math.sqrt((p * (1 - p)) / n);
  const flag = p - 1.96 * se > 0.62 || p + 1.96 * se < 0.38 ? "  <-- HORS GATE" : "";
  return `${(p * 100).toFixed(1)}% [${((p - 1.96 * se) * 100).toFixed(1)}, ${((p + 1.96 * se) * 100).toFixed(1)}]${flag}`;
}

const PAIRS: [Style | null, Style][] = [
  ["outfighter", "wrestler"],
  [null, "wrestler"],
  ["counterpuncher", "wrestler"],
  ["brawler", "wrestler"],
  [null, "outfighter"],
];
const N1 = Number(process.argv[2] ?? 400), N3 = Number(process.argv[3] ?? 300);
const E = (s: Style | null): Edge[] => (s ? [s] : []);

console.log(`=== profondeur 1 · ${N1} combats/duel (1er style = colonne de gauche)`);
for (const [x, y] of PAIRS) console.log(`  ${(x ?? "no style").padEnd(14)} vs ${y.padEnd(14)} ${matchup(N1, 1, E(x), E(y))}`);

console.log(`\n=== profondeur 3 · ${N3} combats/duel`);
for (const [x, y] of PAIRS.slice(0, 3)) console.log(`  ${(x ?? "no style").padEnd(14)} vs ${y.padEnd(14)} ${matchup(N3, 3, E(x), E(y))}`);

const total = Object.values(use).reduce((s, n) => s + n, 0);
const pct = (a: string) => `${(((use[a] ?? 0) / total) * 100).toFixed(1)}%`;
console.log(`\nusage: throw ${pct("throw")} · grapple ${pct("grapple")} · strike ${pct("strike")} · long_jab ${pct("long_jab")}`);
