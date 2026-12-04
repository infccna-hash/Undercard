// Échantillon large, profondeur 3 surtout : là où l'écart se creuse.
// 300 combats par duel en 3-coups, 800 en 1-coup pour la ligne "sans style".
import { STYLE_KEYS, newBoard, outcomeOf, playTurn, type Action, type Board, type Edge, type Side, type Style } from "../src/lib/game/ring.ts";
import { choosePlan, pickTrap } from "../src/lib/game/ring-ai.ts";

let seed = 24681357;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const brain = (b: { depth: number; noise: number }) => ({ move: (bd: Board, e: Record<Side, readonly Edge[]>) => choosePlan(bd, b as never, e, rng) });
const greedy = brain({ depth: 1, noise: 3 });
const think3 = brain({ depth: 3, noise: 3 });

function fight(pa: typeof greedy, pb: typeof greedy, edges: Record<Side, readonly Edge[]>) {
  let b = newBoard(100, 100);
  let o = outcomeOf(b);
  const traps: Record<Side, Action | null> = { a: null, b: null };
  while (!o.over) {
    const s = b.toMove;
    const them: Side = s === "a" ? "b" : "a";
    const p = s === "a" ? pa : pb;
    const plan = p.move(b, edges);
    const preview = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them] });
    const setTrap = !preview.outcome.over ? pickTrap(preview.after, edges, s) : null;
    const t = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them], setTrap });
    traps[them] = null;
    if (setTrap) traps[s] = setTrap;
    b = t.after;
    o = t.outcome;
  }
  return { winner: o.winner };
}

function matchup(x: typeof greedy, y: typeof greedy, count: number, ex: Edge[], ey: Edge[]) {
  let pts = 0;
  for (let i = 0; i < count; i++) {
    const xFirst = i % 2 === 0;
    const r = xFirst ? fight(x, y, { a: ex, b: ey }) : fight(y, x, { a: ey, b: ex });
    pts += r.winner === null ? 0.5 : r.winner === (xFirst ? "a" : "b") ? 1 : 0;
  }
  const p = pts / count;
  const se = Math.sqrt((p * (1 - p)) / count);
  return { p, lo: p - 1.96 * se, hi: p + 1.96 * se };
}
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const pair = (x: Style | null, y: Style, n1: number, n3: number) => {
  const ex: Edge[] = x ? [x] : [], ey: Edge[] = [y];
  const r1 = matchup(greedy, greedy, n1, ex, ey);
  const r3 = matchup(think3, think3, n3, ex, ey);
  const verdict = r3.lo > 0.62 || r3.hi < 0.38 ? "  <-- HORS GATE (3-coups)" : "";
  console.log(
    `${(x ?? "no style").padEnd(14)} vs ${y.padEnd(14)} 1-coup ${pct(r1.p).padStart(6)} [${pct(r1.lo)}, ${pct(r1.hi)}]   ` +
      `3-coups ${pct(r3.p).padStart(6)} [${pct(r3.lo)}, ${pct(r3.hi)}]${verdict}`,
  );
};
const t0 = Date.now();
pair(null, "wrestler", 800, 300);
pair(null, "brawler", 800, 300);
pair("outfighter", "wrestler", 800, 300);
pair("outfighter", "counterpuncher", 800, 300);
pair("outfighter", "brawler", 800, 300);
console.log(`\n${(((Date.now() - t0) / 1000) | 0)} s`);
