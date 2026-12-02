/**
 * Undercard combat engine.
 *
 * Pure, deterministic, framework-free. Both the server (to resolve rounds)
 * and the client (to explain matchups) import from here, so the rules live
 * in exactly one place. Tests: engine.test.ts
 *
 * Each turn both fighters lock in a three-move combo without seeing the
 * other's. The combos play out beat by beat (resolveTurn). Each beat is a
 * simultaneous exchange (resolveRound). Five moves, every move beats two and
 * loses to two:
 *
 *   strike  beats grapple, heavy   (fast hands interrupt slow commitments)
 *   heavy   beats block, grapple   (breaks a guard, shrugs off a clinch)
 *   block   beats strike, feint    (absorbs jabs, refuses to bite)
 *   grapple beats block, feint     (walks through a guard, catches a fake)
 *   feint   beats strike, heavy    (baits the swing, punishes the overreach)
 */

export const MOVES = ["strike", "heavy", "block", "grapple", "feint"] as const;
export type Move = (typeof MOVES)[number];

export interface MoveInfo {
  label: string;
  cost: number; // stamina spent
  damage: number; // damage dealt when this move wins the exchange
  blurb: string;
}

export const MOVE_INFO: Record<Move, MoveInfo> = {
  strike: { label: "Strike", cost: 10, damage: 12, blurb: "Quick and cheap. Beats grapple and heavy." },
  heavy: { label: "Heavy", cost: 25, damage: 24, blurb: "Big swing, big cost. Beats block and grapple." },
  block: { label: "Block", cost: 5, damage: 6, blurb: "Cover up and counter. Beats strike and feint." },
  grapple: { label: "Grapple", cost: 15, damage: 14, blurb: "Close the distance. Beats block and feint." },
  feint: { label: "Feint", cost: 10, damage: 10, blurb: "Show one thing, do another. Beats strike and heavy." },
};

export const BEATS: Record<Move, readonly Move[]> = {
  strike: ["grapple", "heavy"],
  heavy: ["block", "grapple"],
  block: ["strike", "feint"],
  grapple: ["block", "feint"],
  feint: ["strike", "heavy"],
};

/** Damage each fighter takes when both pick the same move. */
const MIRROR_DAMAGE: Record<Move, number> = {
  strike: 8,
  heavy: 16,
  grapple: 6,
  block: 0,
  feint: 0,
};

export const RULES = {
  baseHp: 100,
  hpPerBruise: 4,
  minMaxHp: 60,
  maxBruises: 10,
  bruiseHealHours: 8,
  maxStamina: 100,
  staminaRegen: 10, // per beat, so 30 per turn
  maxRounds: 15, // beats: five turns of three
  beatsPerTurn: 3,
  maxTurns: 5,
  forfeitHours: 24,
  eloK: 32,
  startingRespect: 1000,
} as const;

export interface FighterState {
  hp: number;
  maxHp: number;
  stamina: number;
}

/* ------------------------------------------------------------------ */
/* Skills: small, permanent edges. Two can be equipped at a time.      */
/* Each house fighter teaches one, the first time you beat them.       */
/* Balance: scripts/skill-sim.mts checks every single skill and every  */
/* pair against an unskilled opponent of equal play.                   */
/* ------------------------------------------------------------------ */

export const SKILLS = [
  "iron_guard",
  "heavy_hands",
  "clinch_master",
  "slippery",
  "quick_jab",
  "ring_general",
  "thick_skin",
  "finisher",
] as const;
export type Skill = (typeof SKILLS)[number];
export const MAX_EQUIPPED = 2;

export const SKILL_INFO: Record<Skill, { label: string; blurb: string; teacher: string }> = {
  iron_guard: { label: "Iron guard", blurb: "Your block counters for 9 instead of 6.", teacher: "the_wall" },
  heavy_hands: { label: "Heavy hands", blurb: "Your heavy lands for 27 instead of 24.", teacher: "haymaker" },
  clinch_master: { label: "Clinch master", blurb: "Your grapple lands for 17 instead of 14.", teacher: "clinch_king" },
  slippery: { label: "Slippery", blurb: "When a feint goes wrong, you take 4 less damage.", teacher: "the_liar" },
  quick_jab: { label: "Quick jab", blurb: "Your strike lands for 14 instead of 12.", teacher: "coin_flip" },
  ring_general: { label: "Ring general", blurb: "Your counters hit twice as hard: +100% instead of +50%.", teacher: "old_timer" },
  thick_skin: { label: "Thick skin", blurb: "Your first bruise costs you no health.", teacher: "mirror_man" },
  finisher: { label: "Finisher", blurb: "Deal 6 extra when your opponent is at 30% health or less.", teacher: "counterpunch" },
};

/* ------------------------------------------------------------------ */
/* Weekly rules: one twist for everyone, rotating every Monday.        */
/* A fight keeps the rule it started under. They ride along in the     */
/* same list as skills ("edges"), so every rule check lives here.      */
/* Balance: scripts/combo-sim.mts runs its checks under every rule.    */
/* ------------------------------------------------------------------ */

export const WEEKLY_RULES = {
  standard: { label: "Standard rules", blurb: "No twist this week. Back to basics." },
  cheap_grapple: { label: "Clinch week", blurb: "Grapple costs 10 stamina instead of 15." },
  jab_week: { label: "Jab week", blurb: "Strike lands for 14 instead of 12." },
  counter_week: { label: "Counter week", blurb: "Counters hit twice as hard: +100% instead of +50%." },
  flow_week: { label: "Flow week", blurb: "Flow bonuses double: +6 for two in a row, +12 for three." },
  iron_week: { label: "Iron week", blurb: "Block counters for 10 instead of 6." },
  second_wind: { label: "Second wind", blurb: "Recover 13 stamina a beat instead of 10." },
  cheap_feint: { label: "Liar's week", blurb: "Feint costs 5 stamina instead of 10." },
} as const;
export type RuleKey = keyof typeof WEEKLY_RULES;
export const RULE_KEYS = Object.keys(WEEKLY_RULES) as RuleKey[];
/** A skill, or the week's rule. */
export type Edge = Skill | RuleKey;

export function isRuleKey(v: unknown): v is RuleKey {
  return typeof v === "string" && v in WEEKLY_RULES;
}

/** The rule for the week starting on this Monday (YYYY-MM-DD). The order is fixed so players can plan. */
export function ruleForWeek(weekStart: string): RuleKey {
  const weeks = Math.floor(Date.parse(`${weekStart}T00:00:00Z`) / (7 * 86_400_000));
  const order: RuleKey[] = ["standard", "cheap_grapple", "counter_week", "jab_week", "flow_week", "iron_week", "second_wind", "cheap_feint"];
  return order[((weeks % order.length) + order.length) % order.length];
}

export function isSkill(v: unknown): v is Skill {
  return typeof v === "string" && (SKILLS as readonly string[]).includes(v);
}

/** Cleans a stored loadout: known skills only, no repeats, at most two. */
export function loadout(skills: readonly string[] | null | undefined): Skill[] {
  return [...new Set((skills ?? []).filter(isSkill))].slice(0, MAX_EQUIPPED);
}

/** A fighter's skills plus the fight's weekly rule, ready for the engine. */
export function edgesFor(skills: readonly string[] | null | undefined, rule: string | null | undefined): Edge[] {
  const sk: Edge[] = loadout(skills);
  return isRuleKey(rule) && rule !== "standard" ? [...sk, rule] : sk;
}

export function moveCost(move: Move, edges: readonly Edge[] = []): number {
  if (move === "grapple" && edges.includes("cheap_grapple")) return 10;
  if (move === "feint" && edges.includes("cheap_feint")) return 5;
  return MOVE_INFO[move].cost;
}

export function staminaRegen(edges: readonly Edge[] = []): number {
  return edges.includes("second_wind") ? 13 : RULES.staminaRegen;
}

/** Extra share of a landed counter. */
export function counterShare(edges: readonly Edge[] = []): number {
  return COUNTER_MULTIPLIER + (edges.includes("ring_general") ? 0.5 : 0) + (edges.includes("counter_week") ? 0.5 : 0);
}

/** Damage this move deals when it wins the exchange (or lands on a stumbling opponent). */
export function moveDamage(move: Move, skills: readonly Edge[] = [], target?: FighterState): number {
  let d = MOVE_INFO[move].damage;
  if (move === "block" && skills.includes("iron_guard")) d += 3;
  if (move === "heavy" && skills.includes("heavy_hands")) d += 3;
  if (move === "grapple" && skills.includes("clinch_master")) d += 3;
  if (move === "strike" && skills.includes("quick_jab")) d += 2;
  if (move === "strike" && skills.includes("jab_week")) d += 2;
  if (move === "block" && skills.includes("iron_week")) d += 4;
  if (skills.includes("finisher") && target && target.hp <= target.maxHp * 0.3) d += 6;
  return d;
}

export type Exchange = "a" | "b" | "trade" | "standoff";

export interface RoundResult {
  /** What was actually thrown. A move the fighter couldn't afford becomes a stumble. */
  moveA: Move | "stumble";
  moveB: Move | "stumble";
  damageToA: number;
  damageToB: number;
  exchange: Exchange;
  narration: string;
  after: { a: FighterState; b: FighterState };
}

export function maxHpFor(bruises: number): number {
  const b = clamp(Math.floor(bruises), 0, RULES.maxBruises);
  return Math.max(RULES.minMaxHp, RULES.baseHp - b * RULES.hpPerBruise);
}

export function freshFighter(bruises: number, skills: readonly Edge[] = []): FighterState {
  // Thick skin: the first bruise costs nothing.
  const maxHp = skills.includes("thick_skin") ? maxHpFor(Math.max(0, bruises - 1)) : maxHpFor(bruises);
  return { hp: maxHp, maxHp, stamina: RULES.maxStamina };
}

export function canAfford(state: FighterState, move: Move, skills: readonly Edge[] = []): boolean {
  return state.stamina >= moveCost(move, skills);
}

export function affordableMoves(state: FighterState, skills: readonly Edge[] = []): Move[] {
  return MOVES.filter((m) => canAfford(state, m, skills));
}

export function isMove(value: unknown): value is Move {
  return typeof value === "string" && (MOVES as readonly string[]).includes(value);
}

/**
 * Resolve one simultaneous exchange. Never mutates its inputs.
 * Stamina is spent first, then damage applies, then both fighters regenerate.
 */
export function resolveRound(
  a: FighterState,
  b: FighterState,
  pickA: Move,
  pickB: Move,
  skillsA: readonly Edge[] = [],
  skillsB: readonly Edge[] = [],
): RoundResult {
  const moveA: Move | "stumble" = canAfford(a, pickA, skillsA) ? pickA : "stumble";
  const moveB: Move | "stumble" = canAfford(b, pickB, skillsB) ? pickB : "stumble";

  let damageToA = 0;
  let damageToB = 0;
  let exchange: Exchange;

  if (moveA === "stumble" && moveB === "stumble") {
    exchange = "standoff";
  } else if (moveA === "stumble") {
    exchange = "b";
    damageToA = moveDamage(moveB as Move, skillsB, a);
  } else if (moveB === "stumble") {
    exchange = "a";
    damageToB = moveDamage(moveA, skillsA, b);
  } else if (moveA === moveB) {
    const d = MIRROR_DAMAGE[moveA];
    damageToA = d;
    damageToB = d;
    exchange = d > 0 ? "trade" : "standoff";
  } else if (BEATS[moveA].includes(moveB)) {
    exchange = "a";
    damageToB = moveDamage(moveA, skillsA, b);
    if (moveB === "feint" && skillsB.includes("slippery")) damageToB = Math.max(0, damageToB - 4);
  } else {
    exchange = "b";
    damageToA = moveDamage(moveB, skillsB, a);
    if (moveA === "feint" && skillsA.includes("slippery")) damageToA = Math.max(0, damageToA - 4);
  }

  const spentA = moveA === "stumble" ? 0 : moveCost(moveA, skillsA);
  const spentB = moveB === "stumble" ? 0 : moveCost(moveB, skillsB);

  const next = (s: FighterState, spent: number, dmg: number, skills: readonly Edge[]): FighterState => ({
    maxHp: s.maxHp,
    hp: Math.max(0, s.hp - dmg),
    stamina: clamp(s.stamina - spent + staminaRegen(skills), 0, RULES.maxStamina),
  });

  return {
    moveA,
    moveB,
    damageToA,
    damageToB,
    exchange,
    narration: narrate(moveA, moveB, exchange),
    after: { a: next(a, spentA, damageToA, skillsA), b: next(b, spentB, damageToB, skillsB) },
  };
}

export type FightOutcome =
  | { over: false }
  | { over: true; winner: "a" | "b" | null; reason: "knockout" | "decision" | "double_knockout" };

export function checkOutcome(a: FighterState, b: FighterState, roundsPlayed: number): FightOutcome {
  const aDown = a.hp <= 0;
  const bDown = b.hp <= 0;
  if (aDown && bDown) return { over: true, winner: null, reason: "double_knockout" };
  if (bDown) return { over: true, winner: "a", reason: "knockout" };
  if (aDown) return { over: true, winner: "b", reason: "knockout" };
  if (roundsPlayed >= RULES.maxRounds) {
    // Decision on remaining HP as a share of max, so bruised fighters aren't penalised twice.
    const pa = a.hp / a.maxHp;
    const pb = b.hp / b.maxHp;
    if (Math.abs(pa - pb) < 1e-9) return { over: true, winner: null, reason: "decision" };
    return { over: true, winner: pa > pb ? "a" : "b", reason: "decision" };
  }
  return { over: false };
}

/** Standard Elo. score: 1 win, 0.5 draw, 0 loss, from A's point of view. */
export function eloDelta(ratingA: number, ratingB: number, scoreA: 0 | 0.5 | 1): number {
  const expected = 1 / (1 + 10 ** ((ratingB - ratingA) / 400));
  return Math.round(RULES.eloK * (scoreA - expected));
}

/** Bruises left after `hoursElapsed` of healing. */
export function healBruises(bruises: number, hoursElapsed: number): number {
  const healed = Math.floor(Math.max(0, hoursElapsed) / RULES.bruiseHealHours);
  return Math.max(0, bruises - healed);
}

/** Bruises gained from a finished fight. Everyone leaves marked; losers more so. */
export function bruisesGained(result: "win" | "loss" | "draw"): number {
  return result === "loss" ? 2 : 1;
}

export function addBruises(current: number, gained: number): number {
  return clamp(current + gained, 0, RULES.maxBruises);
}

/* ------------------------------------------------------------------ */
/* Turns and combos                                                    */
/* ------------------------------------------------------------------ */

export type Combo = [Move, Move, Move];

export function isCombo(v: unknown): v is Combo {
  return Array.isArray(v) && v.length === RULES.beatsPerTurn && v.every(isMove);
}

/** Bonus damage for consecutive hits inside one turn: the 2nd in a row and the 3rd in a row. */
export const FLOW_BONUS = [0, 3, 6] as const;
export const COUNTER_MULTIPLIER = 0.5; // extra share of the hit
export const NAMED_COMBO_BONUS = 6;

/**
 * Named combos are secret: the game never lists them. You find one by landing
 * all three of its beats, and then it's yours to see on your loadout.
 */
export const NAMED_COMBOS = {
  one_two_bomb: { label: "One-Two Bomb", moves: ["strike", "strike", "heavy"] },
  shell_and_shove: { label: "Shell & Shove", moves: ["block", "block", "grapple"] },
  smoke_and_mirrors: { label: "Smoke & Mirrors", moves: ["feint", "feint", "strike"] },
  the_vice: { label: "The Vice", moves: ["grapple", "grapple", "heavy"] },
  bait_and_break: { label: "Bait & Break", moves: ["feint", "block", "heavy"] },
} as const satisfies Record<string, { label: string; moves: readonly [Move, Move, Move] }>;
export type NamedCombo = keyof typeof NAMED_COMBOS;

export function namedComboFor(combo: readonly Move[]): NamedCombo | null {
  for (const [k, v] of Object.entries(NAMED_COMBOS)) {
    if (v.moves.every((m, i) => combo[i] === m)) return k as NamedCombo;
  }
  return null;
}

export function comboCost(combo: readonly Move[], skills: readonly Edge[] = []) {
  return combo.reduce((s, m) => s + moveCost(m, skills), 0);
}

export interface TurnCarry {
  counterA: boolean;
  counterB: boolean;
}

/** What made a beat special, for narration and the replay. */
export type BeatTag =
  | { kind: "flow"; side: "a" | "b"; streak: number }
  | { kind: "counter"; side: "a" | "b" }
  | { kind: "counter_ready"; side: "a" | "b" }
  | { kind: "combo"; side: "a" | "b"; combo: NamedCombo };

export interface BeatResult extends RoundResult {
  beat: number; // 1..3 within the turn
  bonusToA: number; // extra damage A took from bonuses
  bonusToB: number;
  tags: BeatTag[];
}

export interface TurnResult {
  beats: BeatResult[]; // may stop early on a knockout
  after: { a: FighterState; b: FighterState };
  carry: TurnCarry;
  outcome: FightOutcome;
  landed: { a: NamedCombo | null; b: NamedCombo | null };
}

/**
 * Play one turn: both three-move combos, beat by beat.
 *   flow: the 2nd and 3rd hits in a row in a turn deal +3 and +6
 *   named combo: land all three beats of one and the third hits +6 harder
 *   counter: win a beat with block or feint and your next beat, if it lands,
 *            hits 50% harder; it carries into the next turn
 * The fight can end mid-turn; remaining beats aren't played.
 */
export function resolveTurn(
  a: FighterState,
  b: FighterState,
  comboA: readonly Move[],
  comboB: readonly Move[],
  skillsA: readonly Edge[] = [],
  skillsB: readonly Edge[] = [],
  carry: TurnCarry = { counterA: false, counterB: false },
  beatsBefore = 0,
): TurnResult {
  let sa = a, sb = b;
  let { counterA, counterB } = carry;
  let streakA = 0, streakB = 0;
  const beats: BeatResult[] = [];
  let outcome: FightOutcome = { over: false };
  const named = { a: namedComboFor(comboA), b: namedComboFor(comboB) };

  for (let i = 0; i < RULES.beatsPerTurn; i++) {
    const r = resolveRound(sa, sb, comboA[i], comboB[i], skillsA, skillsB);
    const tags: BeatTag[] = [];
    let bonusToA = 0, bonusToB = 0;

    const aWon = r.exchange === "a";
    const bWon = r.exchange === "b";
    streakA = aWon ? streakA + 1 : 0;
    streakB = bWon ? streakB + 1 : 0;

    for (const side of ["a", "b"] as const) {
      const won = side === "a" ? aWon : bWon;
      const hadCounter = side === "a" ? counterA : counterB;
      if (!won) continue;
      const base = side === "a" ? r.damageToB : r.damageToA;
      const streak = side === "a" ? streakA : streakB;
      const sideEdges = side === "a" ? skillsA : skillsB;
      let extra = (FLOW_BONUS[Math.min(streak, 3) - 1] ?? 0) * (sideEdges.includes("flow_week") ? 2 : 1);
      if (extra) tags.push({ kind: "flow", side, streak });
      if (hadCounter) {
        extra += Math.floor(base * counterShare(sideEdges));
        tags.push({ kind: "counter", side });
      }
      const combo = named[side];
      if (i === 2 && combo && streak === 3) {
        extra += NAMED_COMBO_BONUS;
        tags.push({ kind: "combo", side, combo });
      }
      if (side === "a") bonusToB += extra;
      else bonusToA += extra;
    }

    // Counters are spent on the next beat whether it lands or not; a defensive win earns a new one.
    counterA = aWon && (r.moveA === "block" || r.moveA === "feint");
    counterB = bWon && (r.moveB === "block" || r.moveB === "feint");
    if (counterA) tags.push({ kind: "counter_ready", side: "a" });
    if (counterB) tags.push({ kind: "counter_ready", side: "b" });

    const after = {
      a: { ...r.after.a, hp: Math.max(0, r.after.a.hp - bonusToA) },
      b: { ...r.after.b, hp: Math.max(0, r.after.b.hp - bonusToB) },
    };
    beats.push({
      ...r,
      beat: i + 1,
      damageToA: r.damageToA + bonusToA,
      damageToB: r.damageToB + bonusToB,
      bonusToA,
      bonusToB,
      tags,
      after,
    });
    sa = after.a;
    sb = after.b;
    outcome = checkOutcome(sa, sb, beatsBefore + i + 1);
    if (outcome.over) break;
  }

  const landedA = beats.some((x) => x.tags.some((t) => t.kind === "combo" && t.side === "a")) ? named.a : null;
  const landedB = beats.some((x) => x.tags.some((t) => t.kind === "combo" && t.side === "b")) ? named.b : null;
  return { beats, after: { a: sa, b: sb }, carry: { counterA, counterB }, outcome, landed: { a: landedA, b: landedB } };
}

function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, n));
}

const LINES: Partial<Record<`${Move}>${Move}`, string>> = {
  "strike>grapple": "caught the clinch attempt with a short jab",
  "strike>heavy": "got there first while the big swing was still loading",
  "heavy>block": "smashed straight through the guard",
  "heavy>grapple": "shrugged off the clinch and landed a heavy one",
  "block>strike": "ate the jab on the forearms and fired back",
  "block>feint": "didn't bite on the fake and tagged the opening",
  "grapple>block": "walked through the guard and dragged them down",
  "grapple>feint": "ignored the fake and tied them up against the wall",
  "feint>strike": "drew the jab and countered off it",
  "feint>heavy": "showed a look, slipped the haymaker, and punished it",
};

/** Narration uses {A} and {B} as placeholders for the fighters' names. */
export function fillNarration(text: string, nameA: string, nameB: string) {
  return text.replaceAll("{A}", nameA).replaceAll("{B}", nameB);
}

function narrate(a: Move | "stumble", b: Move | "stumble", ex: Exchange): string {
  if (a === "stumble" && b === "stumble") return "Both fighters are gassed. Nobody throws anything.";
  if (a === "stumble") return `{A} is out of gas and stumbles. {B} ${verbFor(b as Move)}.`;
  if (b === "stumble") return `{B} is out of gas and stumbles. {A} ${verbFor(a)}.`;
  if (a === b) {
    if (ex === "trade") return `Mirror ${MOVE_INFO[a].label.toLowerCase()}s. Both fighters take one.`;
    return `Both ${a === "block" ? "cover up" : "fake"} and wait. Nothing lands.`;
  }
  if (ex === "a") return `{A} ${LINES[`${a}>${b}`]}.`;
  return `{B} ${LINES[`${b}>${a}`]}.`;
}

function verbFor(m: Move): string {
  return {
    strike: "lands a clean strike",
    heavy: "lands a heavy shot",
    block: "pushes them off with a counter",
    grapple: "takes them down",
    feint: "makes them pay",
  }[m];
}
