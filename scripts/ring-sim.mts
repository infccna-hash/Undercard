/**
 * Does thinking win? Real fights on the real rules (src/lib/game/ring.ts)
 * between players who look ahead different distances, players who move at
 * random and players with fixed habits, under every weekly rule, plus every
 * skill and pair of skills. The game passes only if skill decides fights.
 *
 *   node --experimental-strip-types --no-warnings scripts/ring-sim.mts [scale] [rule]
 *
 * scale 1 is about 100k fights. Use 0.1 for a quick look.
 *
 * About "thinks 2 turns": a two-turn search ends every line on the opponent's
 * reply, so it sees every risk of attacking and none of the payoff, and plays
 * scared. It's kept in the report as a known-weak player, not as a gate.
 */
import { SKILLS, WEEKLY_RULES, newBoard, outcomeOf, playTurn, type Action, type Board, type Edge, type RuleKey, type Side, type Skill } from "../src/lib/game/ring.ts";
import { SCRIPTS, choosePlan, randomPlan, type Brain } from "../src/lib/game/ring-ai.ts";

const SCALE = Number(process.argv[2] ?? 1);
const onlyRule = process.argv[3] as RuleKey | undefined;
const n = (x: number) => Math.max(10, Math.round(x * SCALE));

let seed = 12345;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

type Player = { name: string; move: (b: Board, e: Record<Side, readonly Edge[]>) => Action[] };
const brain = (name: string, b: Brain): Player => ({ name, move: (bd, e) => choosePlan(bd, b, e, rng) });
const random: Player = { name: "random", move: (b, e) => randomPlan(b, e, rng) };
const greedy = brain("thinks 1 turn", { depth: 1, noise: 3 });
const think2 = brain("thinks 2 turns", { depth: 2, noise: 3 });
const think3 = brain("thinks 3 turns", { depth: 3, noise: 3 });
const scripts: Player[] = Object.entries(SCRIPTS).map(([name, f]) => ({ name: `habit: ${name}`, move: (b) => f(b) }));

function fight(pa: Player, pb: Player, edges: Record<Side, readonly Edge[]>) {
  let b = newBoard(100, 100);
  let o = outcomeOf(b);
  while (!o.over) {
    const s = b.toMove;
    const t = playTurn(b, (s === "a" ? pa : pb).move(b, edges), edges[s], edges[s === "a" ? "b" : "a"]);
    b = t.after;
    o = t.outcome;
  }
  return { winner: o.winner, ko: o.reason === "knockout", turns: b.turn - 1 };
}

let total = 0;
/** x's share of points against y; x takes the first corner in half the fights. x carries edgesX. */
function matchup(x: Player, y: Player, count: number, rule: Edge[], edgesX: Edge[] = []) {
  let pts = 0, ko = 0, turns = 0, firstWins = 0, decided = 0;
  for (let i = 0; i < count; i++) {
    const xFirst = i % 2 === 0;
    const ex = [...edgesX, ...rule], ey = rule;
    const r = xFirst ? fight(x, y, { a: ex, b: ey }) : fight(y, x, { a: ey, b: ex });
    pts += r.winner === null ? 0.5 : r.winner === (xFirst ? "a" : "b") ? 1 : 0;
    if (r.ko) ko++;
    if (r.winner) { decided++; if (r.winner === "a") firstWins++; }
    turns += r.turns;
  }
  total += count;
  return { share: pts / count, ko: ko / count, turns: turns / count, firstSeat: decided ? firstWins / decided : 0.5 };
}

const failures: string[] = [];
const check = (ok: boolean, msg: string) => { if (!ok) failures.push(msg); };
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const line = (x: string, y: string, r: ReturnType<typeof matchup>) =>
  console.log(`${x.padEnd(16)} vs ${y.padEnd(16)} ${pct(r.share).padStart(6)}   KO ${pct(r.ko).padStart(6)}   ${r.turns.toFixed(1).padStart(4)} turns   first corner wins ${pct(r.firstSeat)}`);

const t0 = Date.now();
const rules = (onlyRule ? [onlyRule] : Object.keys(WEEKLY_RULES)) as RuleKey[];
for (const rule of rules) {
  const re: Edge[] = rule === "standard" ? [] : [rule];
  console.log(`\n== ${WEEKLY_RULES[rule].label} ==`);
  const run = (x: Player, y: Player, count: number) => { const r = matchup(x, y, count, re); line(x.name, y.name, r); return r; };

  const g = run(greedy, random, n(1500));
  check(g.share >= 0.95, `${rule}: a one-turn thinker should crush random play (${pct(g.share)})`);
  for (const s of scripts) {
    const r = run(greedy, s, n(1000));
    check(r.share >= 0.85, `${rule}: "${s.name}" shouldn't hold up against a thinker (${pct(r.share)})`);
  }
  run(think2, greedy, n(1500)); // reported, not gated (see the note at the top)
  const t3 = run(think3, greedy, n(300));
  check(t3.share >= 0.62, `${rule}: thinking three turns ahead should beat one (${pct(t3.share)})`);
  const t32 = run(think3, think2, n(300));
  check(t32.share >= 0.58, `${rule}: thinking three turns ahead should beat two (${pct(t32.share)})`);

  const m1 = run(greedy, greedy, n(3000));
  check(m1.firstSeat >= 0.38 && m1.firstSeat <= 0.62, `${rule}: first corner should win about half of one-turn mirrors (${pct(m1.firstSeat)})`);
  const m3 = run(think3, think3, n(300));
  check(m3.firstSeat >= 0.38 && m3.firstSeat <= 0.62, `${rule}: first corner should win about half of three-turn mirrors (${pct(m3.firstSeat)})`);
}

if (!onlyRule) {
  console.log("\n== Skills: the loadout's side against nothing, equal players ==");
  const singles = SKILLS.map((s) => [s] as Skill[]);
  const pairs: Skill[][] = [];
  for (let i = 0; i < SKILLS.length; i++) for (let j = i + 1; j < SKILLS.length; j++) pairs.push([SKILLS[i], SKILLS[j]]);
  for (const lo of [...singles, ...pairs]) {
    const r1 = matchup(greedy, greedy, n(800), [], lo);
    const r2 = matchup(think2, think2, n(150), [], lo);
    const share = (r1.share * 2 + r2.share) / 3;
    const ceiling = lo.length === 1 ? 0.6 : 0.66;
    console.log(`${lo.join(" + ").padEnd(28)} ${pct(share)}  (1-turn ${pct(r1.share)}, 2-turn ${pct(r2.share)})`);
    check(share <= ceiling, `${lo.join(" + ")} is too strong (${pct(share)} > ${pct(ceiling)})`);
    check(share >= 0.45, `${lo.join(" + ")} is a trap: it makes you worse (${pct(share)})`);
  }
}

console.log(`\n${total} fights in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
if (failures.length) {
  console.log("\nFAIL");
  for (const f of failures) console.log(" - " + f);
  process.exit(1);
}
console.log("PASS");
