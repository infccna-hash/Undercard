/**
 * Does thinking win? Real fights on the real rules (src/lib/game/ring.ts)
 * between players who look ahead different distances, players who move at
 * random and players with fixed habits, under every weekly rule, plus every
 * skill and pair of skills. The game passes only if skill decides fights.
 *
 *   node --experimental-strip-types --no-warnings scripts/ring-sim.mts [scale] [section]
 *
 * section: a weekly rule key, or styles | skills | gear, or several joined by
 * commas. Every section reseeds from its own name when it starts, so a section
 * gives the same fights whether it runs alone, with others, or in the full
 * run: a shard IS the full run's section, and a before/after of one section
 * costs that section, not the whole sim. (Before 5 Dec 2026 the whole run was
 * one stream from 12345, so a section's numbers depended on everything before
 * it and a shard could only be compared with the same shard.)
 *
 * Exit codes: 0 pass · 1 a balance FAIL · 2 nothing ran or bad arguments ·
 * 3 balance passed but the WATCHED list is out of date.
 *
 * scale 1 is about 100k fights. Use 0.1 for a quick look.
 *
 * About "thinks 2 turns": a two-turn search ends every line on the opponent's
 * reply, so it sees every risk of attacking and none of the payoff, and plays
 * scared. It's kept in the report as a known-weak player, not as a gate.
 */
import { GEAR, SKILLS, STYLE_KEYS, WEEKLY_RULES, newBoard, outcomeOf, playTurn, type Action, type Board, type Edge, type RuleKey, type Side, type Skill, type Style } from "../src/lib/game/ring.ts";
const RULES_HP = 140; // RULES.baseHp (engine.ts)
import { SCRIPTS, choosePlan, pickTrap, randomPlan, type Brain } from "../src/lib/game/ring-ai.ts";

const SCALE = Number(process.argv[2] ?? 1);
const only = process.argv[3]?.split(",").filter(Boolean);
const SECTIONS = ["styles", "skills", "gear"];
for (const o of only ?? []) {
  if (!(o in WEEKLY_RULES) && !SECTIONS.includes(o)) {
    console.error(`unknown section "${o}": use a rule (${Object.keys(WEEKLY_RULES).join(", ")}) or ${SECTIONS.join(", ")}`);
    process.exit(2);
  }
}
const want = (section: string) => !only || only.includes(section);
const n = (x: number) => Math.max(10, Math.round(x * SCALE));

let seed = 12345;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
/** Each section starts its own stream, from its name, so it doesn't depend on what ran before it. */
const reseed = (section: string) => {
  seed = [...section].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
};

type Player = { name: string; move: (b: Board, e: Record<Side, readonly Edge[]>) => Action[]; traps?: boolean };
const brain = (name: string, b: Brain): Player => ({ name, move: (bd, e) => choosePlan(bd, b, e, rng), traps: true });
const random: Player = { name: "random", move: (b, e) => randomPlan(b, e, rng) };
const greedy = brain("thinks 1 turn", { depth: 1, noise: 3 });
const think2 = brain("thinks 2 turns", { depth: 2, noise: 3 });
const think3 = brain("thinks 3 turns", { depth: 3, noise: 3 });
const scripts: Player[] = Object.entries(SCRIPTS).map(([name, f]) => ({ name: `habit: ${name}`, move: (b) => f(b) }));

const usage = new Map<string, number>();
function fight(pa: Player, pb: Player, edges: Record<Side, readonly Edge[]>, track?: string) {
  let b = newBoard(RULES_HP, RULES_HP);
  let o = outcomeOf(b);
  const traps: Record<Side, Action | null> = { a: null, b: null };
  while (!o.over) {
    const s = b.toMove;
    const them: Side = s === "a" ? "b" : "a";
    const p = s === "a" ? pa : pb;
    const plan = p.move(b, edges);
    if (track && p.name === track) for (const a of plan) usage.set(a, (usage.get(a) ?? 0) + 1);
    // Players who think also set their one trap, on the reply they expect.
    const preview = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them] });
    const setTrap = p.traps && !preview.outcome.over ? pickTrap(preview.after, edges, s) : null;
    const t = playTurn(b, plan, edges[s], edges[them], { theirTrap: traps[them], setTrap });
    traps[them] = null;
    if (setTrap) traps[s] = setTrap;
    b = t.after;
    o = t.outcome;
  }
  return { winner: o.winner, ko: o.reason === "knockout", turns: b.turn - 1 };
}

let total = 0;
/** x's share of points against y; x takes the first corner in half the fights. x carries edgesX. */
function matchup(x: Player, y: Player, count: number, rule: Edge[], edgesX: Edge[] = [], edgesY: Edge[] = [], track?: string) {
  let pts = 0, ko = 0, turns = 0, firstWins = 0, decided = 0;
  for (let i = 0; i < count; i++) {
    const xFirst = i % 2 === 0;
    const ex = [...edgesX, ...rule], ey = [...edgesY, ...rule];
    const r = xFirst ? fight(x, y, { a: ex, b: ey }, track) : fight(y, x, { a: ey, b: ex }, track);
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
const watches: { name: string; text: string }[] = [];
const measuredLoadouts = new Set<string>();
/**
 * Lines known to sit past a limit within their uncertainty, each with when to
 * look again. A WATCH line not listed here, or a listed one that is no longer
 * past its limit, exits 3: the list must say what is being watched and why, or
 * WATCH turns into wallpaper the way an always-red gate does.
 */
const WATCHED: Record<string, string> = {};

/**
 * A loadout's share, blended (2 x one-turn + two-turn) / 3, judged against a
 * ceiling and the 45% trap floor WITH the measurement's own uncertainty: at
 * 800 / 150 fights one line is good to about +-3.5 points, so a line 1 point
 * over 66% is not a measured violation. Lines within 1.96 standard errors of
 * a limit are measured again at 4,000 / 750 (+-1.6) and pooled. Then:
 *   beyond the limit by more than 1.96 SE  -> FAIL
 *   past the limit but within it           -> watch (printed, not failed)
 */
function loadoutLine(lo: Edge[], ceiling: number) {
  let n1 = n(800), n2 = n(150);
  let s1 = matchup(greedy, greedy, n1, [], lo).share;
  let s2 = matchup(think2, think2, n2, [], lo).share;
  const blend = () => (s1 * 2 + s2) / 3;
  const se = () => { const p = blend(), v = Math.max(p * (1 - p), 1e-4); return Math.hypot((2 / 3) * Math.sqrt(v / n1), (1 / 3) * Math.sqrt(v / n2)); };
  let extra = "";
  if (Math.abs(blend() - ceiling) < 1.96 * se() || Math.abs(blend() - 0.45) < 1.96 * se()) {
    // The extra sample draws from its own stream, and the section's stream is
    // put back afterwards: re-measuring one line never moves any other line, and
    // every first pass matches a run without re-measuring.
    const first = blend(), saved = seed;
    reseed(`remeasure:${lo.join("+")}`);
    const m1 = n(4000), m2 = n(750);
    const t1 = matchup(greedy, greedy, m1, [], lo).share, t2 = matchup(think2, think2, m2, [], lo).share;
    seed = saved;
    s1 = (s1 * n1 + t1 * m1) / (n1 + m1); s2 = (s2 * n2 + t2 * m2) / (n2 + m2);
    n1 += m1; n2 += m2;
    extra = `  [re-measured: first pass ${pct(first)}, now ${n1} / ${n2}]`;
  }
  const share = blend(), tol = 1.96 * se(), name = lo.join(" + ");
  measuredLoadouts.add(name);
  console.log(`${name.padEnd(28)} ${pct(share)}  (1-turn ${pct(s1)}, 2-turn ${pct(s2)})  \u00b1${(tol * 100).toFixed(1)}${extra}`);
  if (share > ceiling + tol) failures.push(`${name} is too strong (${pct(share)} > ${pct(ceiling)} by more than ${(tol * 100).toFixed(1)})`);
  else if (share > ceiling) watches.push({ name, text: `${name} ${pct(share)}: over ${pct(ceiling)} but within its \u00b1${(tol * 100).toFixed(1)}` });
  if (share < 0.45 - tol) failures.push(`${name} is a trap: it makes you worse (${pct(share)})`);
  else if (share < 0.45) watches.push({ name, text: `${name} ${pct(share)}: under 45% but within its \u00b1${(tol * 100).toFixed(1)}` });
}
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const line = (x: string, y: string, r: ReturnType<typeof matchup>) =>
  console.log(`${x.padEnd(16)} vs ${y.padEnd(16)} ${pct(r.share).padStart(6)}   KO ${pct(r.ko).padStart(6)}   ${r.turns.toFixed(1).padStart(4)} turns   first corner wins ${pct(r.firstSeat)}`);

const t0 = Date.now();
const rules = (Object.keys(WEEKLY_RULES) as RuleKey[]).filter((r) => want(r));
for (const rule of rules) {
  reseed(`rule:${rule}`);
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
  const t3 = run(think3, greedy, n(120));
  check(t3.share >= 0.62, `${rule}: thinking three turns ahead should beat one (${pct(t3.share)})`);
  const t32 = run(think3, think2, n(120));
  check(t32.share >= 0.58, `${rule}: thinking three turns ahead should beat two (${pct(t32.share)})`);

  const m1 = run(greedy, greedy, n(3000));
  check(m1.firstSeat >= 0.38 && m1.firstSeat <= 0.62, `${rule}: first corner should win about half of one-turn mirrors (${pct(m1.firstSeat)})`);
  const m3 = run(think3, think3, n(120));
  check(m3.firstSeat >= 0.38 && m3.firstSeat <= 0.62, `${rule}: first corner should win about half of three-turn mirrors (${pct(m3.firstSeat)})`);
}

if (want("styles")) {
  reseed("styles");
  console.log("\n== Styles: each fighting style against each other (and none), equal players ==");
  const styles: (Style | null)[] = [null, ...STYLE_KEYS];
  for (let i = 0; i < styles.length; i++) {
    for (let j = i + 1; j < styles.length; j++) {
      const x = styles[i], y = styles[j];
      const ex: Edge[] = x ? [x] : [], ey: Edge[] = y ? [y] : [];
      const r1 = matchup(greedy, greedy, n(600), [], ex, ey);
      const r3 = matchup(think3, think3, n(40), [], ex, ey);
      const share = (r1.share + r3.share) / 2;
      console.log(`${(x ?? "no style").padEnd(15)} vs ${(y ?? "no style").padEnd(15)} ${pct(share)}  (1-turn ${pct(r1.share)}, 3-turn ${pct(r3.share)})`);
      if (x && y) check(share >= 0.38 && share <= 0.62, `${x} vs ${y} is lopsided (${pct(share)})`);
      // A style only adds a move, so it can't hurt a perfect player; allow sampling noise, as for skills.
      if (!x) check(share <= 0.55, `${y} makes you worse than no style (${pct(1 - share)} for ${y})`);
    }
  }

  console.log("\n== What strong players actually use ==");
  usage.clear();
  matchup(think3, think3, n(60), [], ["outfighter"], ["wrestler"], "thinks 3 turns");
  matchup(think3, think3, n(60), [], ["counterpuncher"], ["brawler"], "thinks 3 turns");
  const tot = [...usage.values()].reduce((x, y) => x + y, 0);
  const shares = [...usage.entries()].sort((x, y) => y[1] - x[1]).map(([k, v]) => [k, v / tot] as const);
  console.log(shares.map(([k, v]) => `${k} ${pct(v)}`).join("  "));
  const strike = shares.find(([k]) => k === "strike")?.[1] ?? 0;
  check(strike <= 0.3, `strike still does too much of the work (${pct(strike)} of actions)`);
}

if (want("skills")) {
  reseed("skills");
  console.log("\n== Skills: the loadout's side against nothing, equal players ==");
  const singles = SKILLS.map((s) => [s] as Skill[]);
  const pairs: Skill[][] = [];
  for (let i = 0; i < SKILLS.length; i++) for (let j = i + 1; j < SKILLS.length; j++) pairs.push([SKILLS[i], SKILLS[j]]);
  for (const lo of [...singles, ...pairs]) loadoutLine(lo, lo.length === 1 ? 0.6 : 0.66);
}

if (want("gear")) {
  reseed("gear");
  // Gear (weapons, dirty tricks) takes a skill slot, so it answers to the same
  // ceilings: alone at most 60%, with a skill or another piece at most 66%, and
  // never a trap that makes you worse.
  console.log("\n== Gear: weapons and tricks against nothing, equal players ==");
  const loadouts: Edge[][] = [...GEAR.map((g) => [g] as Edge[])];
  for (const g of GEAR) for (const s of SKILLS) loadouts.push([g, s]);
  for (let i = 0; i < GEAR.length; i++) for (let j = i + 1; j < GEAR.length; j++) loadouts.push([GEAR[i], GEAR[j]]);
  for (const lo of loadouts) loadoutLine(lo, lo.length === 1 ? 0.6 : 0.66);
}

console.log(`\n${total} fights in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
// A gate that ran nothing must not pass: e.g. "gear" on a build without gear.
if (total === 0) {
  console.error("no section ran: nothing was tested");
  process.exit(2);
}
const newWatches = watches.filter((w) => !(w.name in WATCHED));
const staleWatches = Object.keys(WATCHED).filter((k) => measuredLoadouts.has(k) && !watches.some((w) => w.name === k));
if (watches.length) {
  console.log("\nWATCH (past a limit, but within the measurement's own uncertainty: not failed)");
  for (const w of watches) console.log(` - ${w.text}${w.name in WATCHED ? `  (re-check: ${WATCHED[w.name]})` : "  NEW: add it to WATCHED with when to re-check it"}`);
}
for (const k of staleWatches) console.log(` - ${k} is in WATCHED but no longer past its limit: remove it`);
if (failures.length) {
  console.log("\nFAIL");
  for (const f of failures) console.log(" - " + f);
  process.exit(1);
}
if (newWatches.length || staleWatches.length) {
  console.log("\nWATCH LIST OUT OF DATE (balance passed; bookkeeping didn't)");
  process.exit(3);
}
console.log("PASS");
