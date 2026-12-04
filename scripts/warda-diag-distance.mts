// Instrumentation : à quelle distance l'outfighter frappe-t-il vraiment,
// et d'où vient son dégât ?  Aucun changement de règle.
import { newBoard, outcomeOf, playTurn, ACTION_INFO, type Action, type Board, type Edge, type Side } from "../src/lib/game/ring.ts";
import { choosePlan, pickTrap } from "../src/lib/game/ring-ai.ts";

let seed = 2468;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const think3 = { depth: 3, noise: 3 };

type Row = { dist: number; action: Action; dmg: number };
function run(log: Row[]) {
  const edges: Record<Side, readonly Edge[]> = { a: ["outfighter"], b: ["wrestler"] };
  let b = newBoard(100, 100);
  let o = outcomeOf(b);
  const traps: Record<Side, Action | null> = { a: null, b: null };
  while (!o.over) {
    const s = b.toMove;
    const them: Side = s === "a" ? "b" : "a";
    const distBefore = Math.abs(b.a.pos - b.b.pos);
    const plan = choosePlan(b, think3 as never, edges, rng);
    const preview = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them] });
    const setTrap = !preview.outcome.over ? pickTrap(preview.after, edges, s) : null;
    const t = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them], setTrap });
    if (s === "a") for (const st of t.steps) log.push({ dist: distBefore, action: st.action, dmg: st.damage });
    traps[them] = null;
    if (setTrap) traps[s] = setTrap;
    b = t.after;
    o = t.outcome;
  }
  return o.winner;
}

const log: Row[] = [];
const winners: Record<string, number> = { a: 0, b: 0, draw: 0 };
for (let i = 0; i < 25; i++) winners[run(log) ?? "draw"]++;

const byDist: Record<number, { n: number; dmg: number; jab: number; jabDmg: number }> = {};
for (const r of log) {
  const k = Math.min(r.dist, 4);
  byDist[k] ??= { n: 0, dmg: 0, jab: 0, jabDmg: 0 };
  byDist[k].n++;
  byDist[k].dmg += r.dmg;
  if (r.action === "long_jab") { byDist[k].jab++; byDist[k].jabDmg += r.dmg; }
}
console.log(`25 combats outfighter(a) vs wrestler(b) profondeur 3 — gagnant: ${JSON.stringify(winners)}`);
console.log(`jab: reach ${ACTION_INFO.long_jab.reach}, dmg ${ACTION_INFO.long_jab.damage}, cost ${ACTION_INFO.long_jab.cost}\n`);
console.log("dist  actions  dmg total  dmg/action   jabs  dmg jab  jab dmg/action");
for (const k of Object.keys(byDist).map(Number).sort((x, y) => x - y)) {
  const v = byDist[k];
  console.log(
    `${k === 4 ? "4+" : k}    ${String(v.n).padStart(5)}    ${String(v.dmg).padStart(7)}    ${(v.dmg / v.n).toFixed(2).padStart(9)}   ` +
      `${String(v.jab).padStart(4)}  ${String(v.jabDmg).padStart(7)}  ${(v.jab ? (v.jabDmg / v.jab).toFixed(2) : "-").padStart(12)}`,
  );
}
const totalDmg = log.reduce((s, r) => s + r.dmg, 0);
const jabDmg = log.filter((r) => r.action === "long_jab").reduce((s, r) => s + r.dmg, 0);
console.log(`\ndégât total infligé par l'outfighter: ${totalDmg} · dont long jab: ${jabDmg} (${((jabDmg / totalDmg) * 100).toFixed(1)}%)`);
const actCount: Record<string, number> = {};
for (const r of log) actCount[r.action] = (actCount[r.action] ?? 0) + 1;
console.log("répartition des actions:", JSON.stringify(Object.entries(actCount).sort((x, y) => y[1] - x[1])));
