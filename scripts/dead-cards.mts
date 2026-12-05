/**
 * Dead cards: a skill that never changes a fight in the ring. Each skill is
 * played against every opponent style twice per seed, once carried and once
 * not, on the SAME random stream, so the only difference between the two
 * fights is the card. A card that changes the winner in fewer than DEAD_SHARE
 * of fights in EVERY pairing (carrier style x opponent) never moves the
 * number: FAIL.
 *
 * Paired, not compared against 50%: a pair's share moves with its partner, and
 * an unpaired comparison needs thousands of fights to see a 3-point effect.
 * With the same stream a dead card gives identical fights, exactly.
 *
 *   node --experimental-strip-types --no-warnings scripts/dead-cards.mts [fights-per-opponent] [--self-test]
 *
 * --self-test adds two controls: a made-up card the engine has never heard of
 * (must be flagged dead) and heavy_hands (must be alive). Exit codes: 0 no
 * dead cards · 1 a real card is dead · 2 a control came out wrong.
 */
import { SKILLS, newBoard, outcomeOf, playTurn, type Action, type Board, type Edge, type Side } from "../src/lib/game/ring.ts";
import { SCRIPTS, choosePlan, pickTrap, type Brain } from "../src/lib/game/ring-ai.ts";

const SELF_TEST = process.argv.includes("--self-test");
const N = Number(process.argv.slice(2).find((a) => !a.startsWith("--")) ?? 300);
const DEAD_SHARE = 0.02;
/**
 * Who the card is tested against: thinking opponents of every style, and two
 * scripted reckless ones. One-turn thinkers almost never swing into a guard or
 * a parry (200 fights: 314 parries, 2 parried hits, 0 counters cashed), so a
 * card that pays off on counters only shows against someone who does.
 */
interface Opp { name: string; edges: Edge[]; script?: (b: Board) => Action[] }
const OPPONENTS: Opp[] = [
  { name: "no style", edges: [] },
  { name: "brawler", edges: ["brawler"] },
  { name: "wrestler", edges: ["wrestler"] },
  { name: "outfighter", edges: ["outfighter"] },
  { name: "counterpuncher", edges: ["counterpuncher"] },
  { name: "script: brawler", edges: [], script: SCRIPTS.brawler },
  { name: "script: bully", edges: [], script: SCRIPTS.bully },
];
/** The card's carrier fights with no style, and as a counterpuncher (who can parry). */
const CARRIER_STYLES: Edge[][] = [[], ["counterpuncher"]];
const BRAIN: Brain = { depth: 1, noise: 3 };

let seed = 1;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

function fight(edges: Record<Side, readonly Edge[]>, scripted: Side | null = null, script?: (b: Board) => Action[]): { winner: Side | null; log: string } {
  let b: Board = newBoard(140, 140);
  let o = outcomeOf(b);
  const traps: Record<Side, Action | null> = { a: null, b: null };
  const log: string[] = [];
  while (!o.over) {
    const s = b.toMove, them: Side = s === "a" ? "b" : "a";
    const plan = s === scripted && script ? script(b) : choosePlan(b, BRAIN, edges, rng);
    const pre = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them] });
    const setTrap = !pre.outcome.over ? pickTrap(pre.after, edges, s) : null;
    const t = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them], setTrap });
    traps[them] = null;
    if (setTrap) traps[s] = setTrap;
    log.push(plan.join("+"), ...t.steps.map((x) => String(x.damage)));
    b = t.after;
    o = t.outcome;
  }
  return { winner: o.winner, log: log.join(",") };
}

/** Against one opponent: in how many fights did carrying the card change the winner, and the fight itself? */
function paired(card: Edge, style: readonly Edge[], opp: Opp) {
  let winnerChanged = 0, fightChanged = 0, pts = 0, ptsWithout = 0;
  for (let i = 0; i < N; i++) {
    const me: Side = i % 2 === 0 ? "a" : "b", them: Side = me === "a" ? "b" : "a";
    const s0 = (0x9e3779b9 * (i + 1)) >>> 0;
    seed = s0;
    const w = fight({ [me]: [...style, card], [them]: opp.edges } as Record<Side, Edge[]>, opp.script ? them : null, opp.script);
    seed = s0;
    const wo = fight({ [me]: [...style], [them]: opp.edges } as Record<Side, Edge[]>, opp.script ? them : null, opp.script);
    if (w.winner !== wo.winner) winnerChanged++;
    if (w.log !== wo.log) fightChanged++;
    pts += w.winner === me ? 1 : w.winner === null ? 0.5 : 0;
    ptsWithout += wo.winner === me ? 1 : wo.winner === null ? 0.5 : 0;
  }
  return { winnerChanged: winnerChanged / N, fightChanged: fightChanged / N, delta: (pts - ptsWithout) / N };
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`.padStart(6);
function judge(card: string): boolean {
  const rows = CARRIER_STYLES.flatMap((style) => OPPONENTS.map((opp) => ({ opp: `${(style[0] ?? "no style").padEnd(14)} vs ${opp.name}`, ...paired(card as Edge, style, opp) })));
  const alive = rows.some((r) => r.winnerChanged >= DEAD_SHARE);
  console.log(`\n${card}: ${alive ? "alive" : "DEAD"}`);
  for (const r of rows) console.log(`  ${r.opp.padEnd(34)} winner changed ${pct(r.winnerChanged)}  fight changed ${pct(r.fightChanged)}  net ${r.delta >= 0 ? "+" : ""}${(r.delta * 100).toFixed(1)} pts`);
  return alive;
}

const t0 = Date.now();
const dead = SKILLS.filter((s) => !judge(s));
let controlsOk = true;
if (SELF_TEST) {
  console.log("\n== Self-test controls ==");
  if (judge("made_up_card")) { console.log("CONTROL WRONG: a card the engine never reads came out alive"); controlsOk = false; }
  if (!judge("heavy_hands")) { console.log("CONTROL WRONG: heavy_hands came out dead"); controlsOk = false; }
}
console.log(`\n${N} fights per pairing, ${CARRIER_STYLES.length * OPPONENTS.length} pairings, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
if (!controlsOk) process.exit(2);
if (dead.length) {
  console.log(`FAIL: dead cards: ${dead.join(", ")} (never change the winner in ${pct(DEAD_SHARE).trim()} of fights against any opponent)`);
  process.exit(1);
}
console.log("PASS: every card changes fights");
