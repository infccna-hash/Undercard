// Échantillon large sur les seuls styles : 400 combats par duel en 1-coup,
// 60 en 3-coups. Reprend fight()/matchup() de scripts/ring-sim.mts sans rien changer.
import { STYLE_KEYS, newBoard, outcomeOf, playTurn, type Action, type Board, type Edge, type Side, type Style } from "../src/lib/game/ring.ts";
import { choosePlan, pickTrap } from "../src/lib/game/ring-ai.ts";

let seed = 987654321;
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

function matchup(x: typeof greedy, y: typeof greedy, count: number, edgesX: Edge[], edgesY: Edge[]) {
  let pts = 0;
  for (let i = 0; i < count; i++) {
    const xFirst = i % 2 === 0;
    const r = xFirst ? fight(x, y, { a: edgesX, b: edgesY }) : fight(y, x, { a: edgesY, b: edgesX });
    pts += r.winner === null ? 0.5 : r.winner === (xFirst ? "a" : "b") ? 1 : 0;
  }
  return pts / count;
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const styles: (Style | null)[] = [null, ...STYLE_KEYS];
const N1 = 400, N3 = 60;
const t0 = Date.now();
for (let i = 0; i < styles.length; i++) {
  for (let j = i + 1; j < styles.length; j++) {
    const x = styles[i], y = styles[j];
    const ex: Edge[] = x ? [x] : [], ey: Edge[] = y ? [y] : [];
    const r1 = matchup(greedy, greedy, N1, ex, ey);
    const r3 = matchup(think3, think3, N3, ex, ey);
    const share = (r1 + r3) / 2;
    const flag = x && y && (share < 0.38 || share > 0.62) ? "  <-- HORS GATE" : !x && share > 0.5 ? "  <-- style PIRE que rien" : "";
    console.log(`${(x ?? "no style").padEnd(15)} vs ${(y ?? "no style").padEnd(15)} ${pct(share).padStart(6)}  (1-coup ${pct(r1)} sur ${N1}, 3-coups ${pct(r3)} sur ${N3})${flag}`);
  }
}
console.log(`\n${(((Date.now() - t0) / 1000) | 0)} s`);
