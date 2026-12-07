/**
 * Undercard's rules, outside the ring itself: health and bruises, respect,
 * skills, weekly rules. The turn-by-turn combat lives in ring.ts and is
 * re-exported from here, so the rest of the app imports from one place.
 *
 * Tests: engine.test.ts, ring.test.ts
 */
import {
  isStyle,
  ACTIONS,
  ACTION_INFO,
  NAMED_COMBOS,
  RING,
  SKILLS,
  WEEKLY_RULES,
  type Action,
  type Edge,
  type RuleKey,
  type Side,
  type Skill,
  type Tag,
} from "./ring.ts";

export * from "./ring.ts";

/** Every action a fighter can take. (Kept under the old names for older readers.) */
export const MOVES = ACTIONS;
export type Move = Action;
export const MOVE_INFO = ACTION_INFO;
export const isMove = (v: unknown): v is Action => typeof v === "string" && (ACTIONS as readonly string[]).includes(v);

/** A tag as stored on a logged action: who it belongs to. */
export type BeatTag = Tag & { side: Side };

export const RULES = {
  baseHp: 140,
  hpPerBruise: 6,
  minMaxHp: 84,
  maxBruises: 10,
  bruiseHealHours: 8,
  maxStamina: RING.maxStamina,
  staminaRegen: RING.regen, // at the start of each of your turns
  actionsPerTurn: RING.actionsPerTurn,
  maxTurns: RING.maxTurns, // both fighters' turns together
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
/* Most are trade-offs, not upgrades: they change how you fight more   */
/* than how hard. Balance: scripts/ring-sim.mts checks every skill and */
/* every pair against an unskilled opponent of equal play.             */
/* ------------------------------------------------------------------ */

export { SKILLS, WEEKLY_RULES, NAMED_COMBOS };
export type { Skill, RuleKey, Edge };
export const MAX_EQUIPPED = 2;

export const SKILL_INFO: Record<Skill, { label: string; blurb: string; teacher: string }> = {
  iron_guard: { label: "Iron guard", blurb: "Your guard takes 2 more off every hit, but covering up no longer gives you stamina back.", teacher: "the_wall" },
  heavy_hands: { label: "Heavy hands", blurb: "Your heavy lands for 3 more.", teacher: "haymaker" },
  clinch_master: { label: "Clinch master", blurb: "Your grapple lands for 3 more.", teacher: "clinch_king" },
  slippery: { label: "Slippery", blurb: "Stepping back costs you nothing.", teacher: "the_liar" },
  quick_jab: { label: "Quick jab", blurb: "Your strike costs 1 stamina instead of 2 and lands for 2 less, and your heavy costs 1 more.", teacher: "coin_flip" },
  ring_general: { label: "Ring general", blurb: "Your counters hit twice as hard: +100% instead of +50%.", teacher: "old_timer" },
  thick_skin: { label: "Thick skin", blurb: "Your first bruise costs you no health.", teacher: "mirror_man" },
  finisher: { label: "Finisher", blurb: "+3 on every hit once they're down to a quarter of their health.", teacher: "counterpunch" },
};

/* ------------------------------------------------------------------ */
/* Weekly rules: one twist for everyone, rotating every Monday.        */
/* A fight keeps the rule it started under. They ride along in the     */
/* same list as skills ("edges").                                      */
/* ------------------------------------------------------------------ */

export const RULE_KEYS = Object.keys(WEEKLY_RULES) as RuleKey[];

export function isRuleKey(v: unknown): v is RuleKey {
  return typeof v === "string" && v in WEEKLY_RULES;
}

/**
 * The old weekly rotation, kept so the rules stay documented and the sim can
 * still name them. Fights that started under one keep it (fights.rule_key).
 */
export const OLD_RULE_ROTATION: readonly RuleKey[] = ["standard", "cheap_grapple", "counter_week", "ropes_week", "footwork_week", "iron_week", "second_wind", "cheap_feint"];

/**
 * The rule for the week starting on this Monday (YYYY-MM-DD). The weekly
 * rotation is retired (keep-or-cut, Dec 2026): eight rule sets to learn were
 * too much for new players, so every new fight is standard. The twists stay in
 * WEEKLY_RULES for fights already running and for a later special event.
 */
export function ruleForWeek(_weekStart: string): RuleKey {
  return "standard";
}

export function isSkill(v: unknown): v is Skill {
  return typeof v === "string" && (SKILLS as readonly string[]).includes(v);
}

/** Cleans a stored loadout: known skills only, no repeats, at most two. */
export function loadout(skills: readonly string[] | null | undefined): Skill[] {
  return [...new Set((skills ?? []).filter(isSkill))].slice(0, MAX_EQUIPPED);
}

/** A fighter's skills plus the fight's weekly rule, ready for the ring. */
export function edgesFor(skills: readonly string[] | null | undefined, rule: string | null | undefined, style?: string | null): Edge[] {
  const sk: Edge[] = loadout(skills);
  if (isStyle(style)) sk.push(style);
  return isRuleKey(rule) && rule !== "standard" ? [...sk, rule] : sk;
}

/* ------------------------------------------------------------------ */
/* Health, bruises, respect                                            */
/* ------------------------------------------------------------------ */

export function maxHpFor(bruises: number): number {
  const b = clamp(Math.floor(bruises), 0, RULES.maxBruises);
  return Math.max(RULES.minMaxHp, RULES.baseHp - b * RULES.hpPerBruise);
}

export function freshFighter(bruises: number, skills: readonly Edge[] = []): FighterState {
  // Thick skin: the first bruise costs nothing.
  const maxHp = skills.includes("thick_skin") ? maxHpFor(Math.max(0, bruises - 1)) : maxHpFor(bruises);
  return { hp: maxHp, maxHp, stamina: RULES.maxStamina };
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
/** When the next bruise heals and when the last one does, as ms from `now`. Null when there's nothing to heal. */
export function healingTimes(bruises: number, bruisesAt: string | Date, now = Date.now()) {
  const step = RULES.bruiseHealHours * 3_600_000;
  const elapsed = Math.max(0, now - new Date(bruisesAt).getTime());
  const left = Math.max(0, bruises - Math.floor(elapsed / step));
  if (!left) return null;
  const next = step - (elapsed % step);
  return { left, nextMs: next, allMs: next + (left - 1) * step };
}

export function bruisesGained(result: "win" | "loss" | "draw"): number {
  return result === "loss" ? 2 : 1;
}

export function addBruises(current: number, gained: number): number {
  return clamp(current + gained, 0, RULES.maxBruises);
}

function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, n));
}

/**
 * Turns `side` still gets before the decision, counting the current turn if it's
 * theirs. Turns alternate, so it's half the remaining turns, rounded up for
 * whoever is on the move.
 */
export function turnsLeftFor(turn: number, toMove: Side, side: Side): number {
  const left = Math.max(0, RING.maxTurns - turn + 1);
  return toMove === side ? Math.ceil(left / 2) : Math.floor(left / 2);
}
