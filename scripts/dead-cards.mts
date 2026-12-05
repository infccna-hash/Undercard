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
 * (must be OFF-RING) and heavy_hands (must be ALIVE). Exit codes: 0 every
 * card is alive or a KNOWN exception · 1 a new non-alive card, or a KNOWN entry
 * whose verdict changed · 2 a control came out wrong.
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
 *
 * The scripted ones are censored: they lose regardless, so no card can change
 * a winner against them and their "winner changed" column stays near zero for
 * every card. They show whether a hook CAN fire, never how much it is worth.
 * Measuring worth needs an equal opponent (same brain as the baseline) with a
 * reckless streak; that opponent is not built yet.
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

/**
 * When does the card do its job? The moment the engine applies it for its
 * carrier. A card with no entry here has no hook in the ring at all.
 */
type Step = ReturnType<typeof playTurn>["steps"][number];
const TRIGGERS: Partial<Record<string, (step: Step, mine: boolean) => boolean>> = {
  iron_guard: (st, mine) => (mine && st.action === "block") || (!mine && st.tags.some((t) => t.kind === "guarded")),
  heavy_hands: (st, mine) => mine && st.action === "heavy",
  clinch_master: (st, mine) => mine && st.action === "grapple",
  slippery: (st, mine) => mine && st.action === "retreat",
  quick_jab: (st, mine) => mine && (st.action === "strike" || st.action === "heavy"),
  ring_general: (st, mine) => mine && st.tags.some((t) => t.kind === "counter"),
  finisher: (st, mine) => mine && st.tags.some((t) => t.kind === "finisher"),
};

function fight(edges: Record<Side, readonly Edge[]>, scripted: Side | null = null, script?: (b: Board) => Action[], carrier: Side | null = null, trigger?: (st: Step, mine: boolean) => boolean): { winner: Side | null; log: string; triggers: number } {
  let b: Board = newBoard(140, 140);
  let o = outcomeOf(b);
  const traps: Record<Side, Action | null> = { a: null, b: null };
  const log: string[] = [];
  let triggers = 0;
  while (!o.over) {
    const s = b.toMove, them: Side = s === "a" ? "b" : "a";
    const plan = s === scripted && script ? script(b) : choosePlan(b, BRAIN, edges, rng);
    const pre = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them] });
    const setTrap = !pre.outcome.over ? pickTrap(pre.after, edges, s) : null;
    const t = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them], setTrap });
    traps[them] = null;
    if (setTrap) traps[s] = setTrap;
    log.push(plan.join("+"), ...t.steps.map((x) => String(x.damage)));
    if (trigger && carrier) for (const st of t.steps) if (trigger(st, s === carrier)) triggers++;
    b = t.after;
    o = t.outcome;
  }
  return { winner: o.winner, log: log.join(","), triggers };
}

/** Against one opponent: in how many fights did carrying the card change the winner, and the fight itself? */
function paired(card: Edge, style: readonly Edge[], opp: Opp) {
  let winnerChanged = 0, fightChanged = 0, pts = 0, ptsWithout = 0, triggers = 0;
  for (let i = 0; i < N; i++) {
    const me: Side = i % 2 === 0 ? "a" : "b", them: Side = me === "a" ? "b" : "a";
    const s0 = (0x9e3779b9 * (i + 1)) >>> 0;
    seed = s0;
    const w = fight({ [me]: [...style, card], [them]: opp.edges } as Record<Side, Edge[]>, opp.script ? them : null, opp.script, me, TRIGGERS[card]);
    triggers += w.triggers;
    seed = s0;
    const wo = fight({ [me]: [...style], [them]: opp.edges } as Record<Side, Edge[]>, opp.script ? them : null, opp.script);
    if (w.winner !== wo.winner) winnerChanged++;
    if (w.log !== wo.log) fightChanged++;
    pts += w.winner === me ? 1 : w.winner === null ? 0.5 : 0;
    ptsWithout += wo.winner === me ? 1 : wo.winner === null ? 0.5 : 0;
  }
  return { winnerChanged: winnerChanged / N, fightChanged: fightChanged / N, delta: (pts - ptsWithout) / N, triggers };
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`.padStart(6);
/**
 * Four verdicts, because "changed nothing" has different causes and fixes:
 *   ALIVE        it changes the winner in at least DEAD_SHARE of fights somewhere
 *   OFF-RING     the ring never reads it (no trigger at all): it belongs outside a ring slot
 *   UNREACHABLE  it has a hook, but it never fired against a thinking opponent: make the moment happen
 *                (firing only against the scripted ones doesn't count: they lose regardless)
 *   DEAD         its hook fired and still never changed a winner: the card itself is too weak
 */
type Verdict = "ALIVE" | "OFF-RING" | "UNREACHABLE" | "DEAD";
function judge(card: string): Verdict {
  const rows = CARRIER_STYLES.flatMap((style) => OPPONENTS.map((opp) => ({ opp: `${(style[0] ?? "no style").padEnd(14)} vs ${opp.name}`, ...paired(card as Edge, style, opp) })));
  const fired = rows.reduce((n, r) => n + r.triggers, 0);
  // Scripted opponents lose regardless, so a card that only fires against them
  // has never been tested in a fight it could decide: judge reach on thinkers.
  const firedThinking = rows.filter((r) => !r.opp.includes("script:")).reduce((n, r) => n + r.triggers, 0);
  const verdict: Verdict = rows.some((r) => r.winnerChanged >= DEAD_SHARE) ? "ALIVE" : !TRIGGERS[card] ? "OFF-RING" : firedThinking === 0 ? "UNREACHABLE" : "DEAD";
  console.log(`\n${card}: ${verdict}  (trigger fired ${firedThinking} times against thinking opponents, ${fired - firedThinking} against scripted ones)`);
  for (const r of rows) console.log(`  ${r.opp.padEnd(34)} winner changed ${pct(r.winnerChanged)}  fight changed ${pct(r.fightChanged)}  fired ${String(r.triggers).padStart(5)}  net ${r.delta >= 0 ? "+" : ""}${(r.delta * 100).toFixed(1)} pts`);
  return verdict;
}

/**
 * Cards whose non-ALIVE verdict is understood, each with why and what fixes it.
 * They exit 0 so the gate stays a signal: only something NEW fails it. An entry
 * whose verdict changes (fixed, or worse) fails too, so this list never goes stale.
 */
const KNOWN: Partial<Record<string, { verdict: Verdict; why: string }>> = {
  thick_skin: { verdict: "OFF-RING", why: "its only effect is before the fight (engine.ts maxHp on bruises); it should leave the ring slots" },
  ring_general: { verdict: "UNREACHABLE", why: "counters never happen between one-turn thinkers; needs an equal opponent who sometimes swings into a parry" },
};

const t0 = Date.now();
const verdicts = SKILLS.map((s) => [s, judge(s)] as const);
const known = verdicts.filter(([c, v]) => v !== "ALIVE" && KNOWN[c]?.verdict === v);
const stale = verdicts.filter(([c, v]) => KNOWN[c] && KNOWN[c]!.verdict !== v);
const fresh = verdicts.filter(([c, v]) => v !== "ALIVE" && !KNOWN[c]);
let controlsOk = true;
if (SELF_TEST) {
  console.log("\n== Self-test controls ==");
  if (judge("made_up_card") !== "OFF-RING") { console.log("CONTROL WRONG: a card the engine never reads did not come out OFF-RING"); controlsOk = false; }
  if (judge("heavy_hands") !== "ALIVE") { console.log("CONTROL WRONG: heavy_hands did not come out ALIVE"); controlsOk = false; }
}
console.log(`\n${N} fights per pairing, ${CARRIER_STYLES.length * OPPONENTS.length} pairings, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
if (!controlsOk) process.exit(2);
for (const [c, v] of known) console.log(`known: ${c} ${v} (${KNOWN[c]!.why})`);
const failures = [
  ...fresh.map(([c, v]) => `${c} is ${v}: none changes the winner in ${pct(DEAD_SHARE).trim()} of fights in any pairing`),
  ...stale.map(([c, v]) => `${c} is now ${v}, not the known ${KNOWN[c]!.verdict}: update or remove its KNOWN entry`),
];
if (failures.length) {
  console.log("FAIL");
  for (const m of failures) console.log(` - ${m}`);
  process.exit(1);
}
console.log(`PASS: every card changes fights${known.length ? `, apart from the ${known.length} known above` : ""}`);
