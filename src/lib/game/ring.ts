/**
 * The ring: Undercard's turn-based combat.
 *
 * Pure, deterministic, nothing hidden. Fighters take turns. On your turn you
 * take up to two actions; the other fighter sees exactly what happened before
 * answering. The same actions in the same position always give the same
 * result, so the game can show the outcome of any action before you commit.
 *
 * The ring is a line of seven squares. Distance decides what reaches:
 *   strike, feint        reach 2 squares
 *   heavy, grapple, shove need you next to them (distance 1)
 * Standing at either end means you're on the ropes: every hit on you lands
 * harder, and you can't back up.
 *
 * Tests: ring.test.ts. Balance: scripts/ring-sim.mts.
 */

/** The nine actions everyone has. */
export const BASIC_ACTIONS = ["advance", "retreat", "strike", "heavy", "grapple", "feint", "shove", "block", "rest"] as const;
/** One signature move per fighting style. */
export const SIGNATURES = ["long_jab", "throw", "parry", "charge"] as const;
/** Spend a full momentum meter for one extra action this turn. */
/** Weapons and dirty tricks: an action each, usable only with that gear equipped. */
export const GEAR_ACTIONS = ["stab", "swing", "sand"] as const;
export const ACTIONS = [...BASIC_ACTIONS, ...SIGNATURES, "surge", ...GEAR_ACTIONS] as const;
export type Action = (typeof ACTIONS)[number];
export type Side = "a" | "b";

export const RING = {
  squares: 7,
  startA: 1,
  startB: 5,
  actionsPerTurn: 2,
  maxStamina: 10,
  regen: 2, // at the start of your turn
  maxTurns: 30, // fifteen each, then a decision
  ropesBonus: 4,
  openBonus: 6,
  flowBonus: 3, // second landed hit in one turn
  comboBonus: 6,
  counterShare: 0.5,
  maxMomentum: 3,
  momentumHit: 12, // a landed hit at least this big builds a point of momentum
  trapDamage: 8, // walking into a trap
} as const;

export interface ActionInfo {
  label: string;
  cost: number;
  reach: number | null; // null: no target needed
  damage: number;
  guarded: number | null; // damage into a guard; null = goes straight through
  endsTurn?: boolean;
  blurb: string;
}

export const ACTION_INFO: Record<Action, ActionInfo> = {
  advance: { label: "Step in", cost: 0, reach: null, damage: 0, guarded: null, blurb: "Move one square closer." },
  retreat: { label: "Step back", cost: 1, reach: null, damage: 0, guarded: null, blurb: "Move one square away. Not off the ropes, not while tied up." },
  strike: { label: "Strike", cost: 2, reach: 2, damage: 8, guarded: 2, blurb: "Reaches two squares. A guard takes most of it." },
  heavy: { label: "Heavy", cost: 4, reach: 1, damage: 20, guarded: 4, blurb: "Up close. Huge, but a guard soaks it and earns them a counter, and you're open until your next turn." },
  grapple: { label: "Grapple", cost: 3, reach: 1, damage: 7, guarded: null, blurb: "Up close. Goes through a guard, breaks it, and ties them up: they can't step back next turn." },
  feint: { label: "Feint", cost: 1, reach: 2, damage: 0, guarded: null, blurb: "Reaches two squares. If they're guarding, the guard drops and they lose 2 stamina." },
  shove: { label: "Shove", cost: 1, reach: 1, damage: 0, guarded: null, blurb: "Up close. Push them one square back towards the ropes, and their guard drops." },
  block: { label: "Guard", cost: 0, reach: null, damage: 0, guarded: null, endsTurn: true, blurb: "Ends your turn. Cover up until your next turn and catch your breath (+1 stamina)." },
  rest: { label: "Breathe", cost: 0, reach: null, damage: 0, guarded: null, endsTurn: true, blurb: "Ends your turn. Get 3 stamina back, but you're not covered." },
  long_jab: { label: "Long jab", cost: 3, reach: 3, damage: 6, guarded: 1, blurb: "Outfighter. Reaches three squares: hit them before they can reach you." },
  throw: { label: "Throw", cost: 4, reach: 1, damage: 8, guarded: null, blurb: "Wrestler. Up close, through the guard: you swap squares, so whoever was on the ropes isn't any more." },
  parry: { label: "Parry", cost: 0, reach: null, damage: 0, guarded: null, endsTurn: true, blurb: "Counterpuncher. Ends your turn. Strikes into it do nothing and earn you a counter; a heavy still gets through a little." },
  charge: { label: "Charge", cost: 4, reach: 3, damage: 12, guarded: 3, blurb: "Slugger. From two or three squares away: rush in next to them and hit." },
  surge: { label: "Surge", cost: 0, reach: null, damage: 0, guarded: null, blurb: "Spend a full momentum meter: one extra action this turn." },
  stab: { label: "Stab", cost: 2, reach: 1, damage: 5, guarded: 1, blurb: "Knife. Up close. A clean stab makes them bleed 2 at the start of each of their next three turns, until they guard." },
  swing: { label: "Swing", cost: 3, reach: 2, damage: 9, guarded: 3, blurb: "Stick. Needs exactly two squares of room: never up close, never while tied up. Once a turn, and it leaves you open until your next turn." },
  sand: { label: "Sand", cost: 1, reach: 2, damage: 0, guarded: null, blurb: "Dirty trick, once a fight. Through the guard: their next turn has one action instead of two." },
};

export const STYLES = {
  outfighter: { label: "Outfighter", signature: "long_jab", blurb: "Keeps you at the end of a long jab." },
  wrestler: { label: "Wrestler", signature: "throw", blurb: "Ties you up and turns the ring around." },
  counterpuncher: { label: "Counterpuncher", signature: "parry", blurb: "Waits for your shot and makes you pay." },
  brawler: { label: "Slugger", signature: "charge", blurb: "Closes the distance before you can think." },
} as const satisfies Record<string, { label: string; signature: (typeof SIGNATURES)[number]; blurb: string }>;
export type Style = keyof typeof STYLES;
export const STYLE_KEYS = Object.keys(STYLES) as Style[];
export const isStyle = (v: unknown): v is Style => typeof v === "string" && v in STYLES;
const SIGNATURE_STYLE: Record<(typeof SIGNATURES)[number], Style> = { long_jab: "outfighter", throw: "wrestler", parry: "counterpuncher", charge: "brawler" };

/** Actions a trap can be set for: anything you do to them, not covering up. */
export const TRAPPABLE: readonly Action[] = ["advance", "retreat", "strike", "heavy", "grapple", "feint", "shove", "long_jab", "throw", "charge"];

/* ------------------------------------------------------------------ */
/* Edges: skills and the week's rule                                  */
/* ------------------------------------------------------------------ */

export const SKILLS = ["iron_guard", "heavy_hands", "clinch_master", "slippery", "quick_jab", "ring_general", "thick_skin", "finisher"] as const;
export type Skill = (typeof SKILLS)[number];

export const WEEKLY_RULES = {
  standard: { label: "Standard rules", blurb: "No twist this week. Back to basics." },
  cheap_grapple: { label: "Clinch week", blurb: "Grapple costs 1 stamina instead of 2." },
  ropes_week: { label: "Ropes week", blurb: "Hits on the ropes land +8 instead of +4." },
  counter_week: { label: "Counter week", blurb: "Counters hit twice as hard: +100% instead of +50%." },
  footwork_week: { label: "Footwork week", blurb: "Stepping back costs nothing." },
  iron_week: { label: "Iron week", blurb: "A guard takes 2 off every heavy and strike that hits it." },
  second_wind: { label: "Second wind", blurb: "Get 3 stamina back at the start of your turn instead of 2." },
  cheap_feint: { label: "Liar's week", blurb: "Feint costs nothing." },
} as const;
export type RuleKey = keyof typeof WEEKLY_RULES;
/** Gear: a weapon or a dirty trick, equipped in a skill slot. Each unlocks one action. */
export const GEAR = ["knife", "stick", "sand_pocket"] as const;
export type Gear = (typeof GEAR)[number];
export const GEAR_ACTION: Record<Gear, (typeof GEAR_ACTIONS)[number]> = { knife: "stab", stick: "swing", sand_pocket: "sand" };
const ACTION_GEAR: Record<(typeof GEAR_ACTIONS)[number], Gear> = { stab: "knife", swing: "stick", sand: "sand_pocket" };
export const isGear = (x: unknown): x is Gear => (GEAR as readonly unknown[]).includes(x);
export const BLEED = { turns: 3, damage: 2 } as const;

export type Edge = Skill | RuleKey | Style | Gear;

export function costOf(action: Action, edges: readonly Edge[] = []): number {
  let c: number = ACTION_INFO[action].cost;
  if (action === "grapple" && edges.includes("cheap_grapple")) c -= 1;
  if (action === "feint" && edges.includes("cheap_feint")) c = 0;
  if (action === "retreat" && (edges.includes("slippery") || edges.includes("footwork_week"))) c = 0;
  if (action === "strike" && edges.includes("quick_jab")) c -= 1;
  if (action === "heavy" && edges.includes("quick_jab")) c += 1;
  return c;
}

export function regenOf(edges: readonly Edge[] = []): number {
  return edges.includes("second_wind") ? 3 : RING.regen;
}

export function counterShareOf(edges: readonly Edge[] = []): number {
  return RING.counterShare + (edges.includes("ring_general") ? 0.5 : 0) + (edges.includes("counter_week") ? 0.5 : 0);
}

function baseDamage(action: Action, edges: readonly Edge[]): number {
  let d = ACTION_INFO[action].damage;
  if (action === "heavy" && edges.includes("heavy_hands")) d += 3;
  if (action === "strike" && edges.includes("quick_jab")) d -= 2;
  if (action === "grapple" && edges.includes("clinch_master")) d += 3;
  return d;
}

function guardedDamage(action: Action, edgesAtk: readonly Edge[], edgesDef: readonly Edge[], parry = false): number {
  const g = ACTION_INFO[action].guarded ?? 0;
  if (parry && action !== "heavy") return 0;
  let d = g;
  if (edgesDef.includes("iron_guard")) d -= 2;
  if (edgesDef.includes("iron_week")) d -= 2;
  return Math.max(0, d);
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

export interface Fighter {
  hp: number;
  maxHp: number;
  stamina: number;
  pos: number;
  guard: boolean; // covered until their next turn
  open: boolean; // threw a heavy: hits on them land harder until their next turn
  counter: boolean; // their next landed hit lands harder
  tied: boolean; // grappled: can't step back on their next turn
  chain: Action[]; // their last three non-movement actions, for named combos
  momentum: number; // 0..3; a full meter buys a surge
  parry: boolean; // their guard is a parry (counterpuncher)
  trap: boolean; // they've set a trap that's waiting for the other fighter's turn (what it's for is hidden)
  trapUsed: boolean; // one trap per fight
  bleed: number; // turns of bleeding left (knife): BLEED.damage at the start of each of their turns
  blind: boolean; // sand in the eyes: their next turn has one action
  sandUsed: boolean; // one handful of sand per fight
}

export interface Board {
  a: Fighter;
  b: Fighter;
  toMove: Side;
  turn: number; // 1-based: the turn being played now
}

export const other = (s: Side): Side => (s === "a" ? "b" : "a");

export function newFighter(maxHp: number, pos: number): Fighter {
  return { hp: maxHp, maxHp, stamina: RING.maxStamina, pos, guard: false, open: false, counter: false, tied: false, chain: [], momentum: 0, parry: false, trap: false, trapUsed: false, bleed: 0, blind: false, sandUsed: false };
}

export function newBoard(maxHpA: number, maxHpB: number): Board {
  return { a: newFighter(maxHpA, RING.startA), b: newFighter(maxHpB, RING.startB), toMove: "a", turn: 1 };
}

export const distance = (b: Board) => Math.abs(b.a.pos - b.b.pos);
export const onRopes = (f: Fighter) => f.pos === 0 || f.pos === RING.squares - 1;

/** How many actions this turn allows. The fighter who opens the fight only gets one on their first turn. */
export const actionsThisTurn = (b: Board) => (b.turn === 1 || b[b.toMove].blind ? 1 : RING.actionsPerTurn);

/** Older stored boards lack the newer fields: fill them in. */
export function normalizeFighter(f: Partial<Fighter> & Pick<Fighter, "hp" | "maxHp" | "stamina" | "pos">): Fighter {
  return { guard: false, open: false, counter: false, tied: false, chain: [], momentum: 0, parry: false, trap: false, trapUsed: false, bleed: 0, blind: false, sandUsed: false, ...f };
}

/* ------------------------------------------------------------------ */
/* Named combos: secret. Your last three non-movement actions, ending  */
/* on a hit that lands.                                                */
/* ------------------------------------------------------------------ */

export const NAMED_COMBOS = {
  one_two_bomb: { label: "One-Two Bomb", moves: ["strike", "strike", "heavy"] },
  shell_and_shove: { label: "Shell & Shove", moves: ["block", "block", "grapple"] },
  smoke_and_mirrors: { label: "Smoke & Mirrors", moves: ["feint", "feint", "strike"] },
  the_vice: { label: "The Vice", moves: ["grapple", "grapple", "heavy"] },
  bait_and_break: { label: "Bait & Break", moves: ["feint", "block", "heavy"] },
} as const satisfies Record<string, { label: string; moves: readonly [Action, Action, Action] }>;
export type NamedCombo = keyof typeof NAMED_COMBOS;

export function namedComboFor(chain: readonly Action[]): NamedCombo | null {
  if (chain.length < 3) return null;
  const last = chain.slice(-3);
  for (const [k, v] of Object.entries(NAMED_COMBOS)) if (v.moves.every((m, i) => last[i] === m)) return k as NamedCombo;
  return null;
}

/* ------------------------------------------------------------------ */
/* Rules                                                               */
/* ------------------------------------------------------------------ */

export type Why =
  | "reach" // too far
  | "stamina"
  | "blocked_square" // can't step into them
  | "ropes" // can't back off the ropes
  | "tied"
  | "pinned" // can't shove someone off the ropes
  | "turn_over"
  | "no_heavy_twice"
  | "not_your_style"
  | "momentum"
  | "too_close"
  | "not_equipped" // a weapon or trick you didn't bring
  | "used" // the once-a-fight trick is spent
  | "once_a_turn";

/** Why an action can't be taken right now, or null if it can. */
export function whyNot(b: Board, action: Action, edges: readonly Edge[] = [], taken: readonly Action[] = []): Why | null {
  const me = b[b.toMove];
  const them = b[other(b.toMove)];
  const d = Math.abs(me.pos - them.pos);
  const used = taken.filter((t) => t !== "surge").length;
  const allowed = actionsThisTurn(b) + (taken.includes("surge") ? 1 : 0);
  if (used >= allowed || taken.some((t) => ACTION_INFO[t].endsTurn)) return "turn_over";
  if (action === "surge") return me.momentum < RING.maxMomentum ? "momentum" : taken.includes("surge") ? "turn_over" : null;
  if ((SIGNATURES as readonly string[]).includes(action) && !edges.includes(SIGNATURE_STYLE[action as (typeof SIGNATURES)[number]])) return "not_your_style";
  if ((GEAR_ACTIONS as readonly string[]).includes(action) && !edges.includes(ACTION_GEAR[action as (typeof GEAR_ACTIONS)[number]])) return "not_equipped";
  if (action === "sand" && me.sandUsed) return "used";
  if (me.stamina < costOf(action, edges)) return "stamina";
  const reach = ACTION_INFO[action].reach;
  if (reach !== null && d > reach) return "reach";
  const dir = Math.sign(them.pos - me.pos);
  if (action === "advance" && d <= 1) return "blocked_square";
  if ((action === "charge" || action === "swing") && d < 2) return "too_close";
  if (action === "swing" && me.tied) return "tied";
  if (action === "retreat") {
    if (me.tied) return "tied";
    const to = me.pos - dir;
    if (to < 0 || to >= RING.squares) return "ropes";
  }
  if (action === "shove" && onRopes(them)) return "pinned";
  if (action === "heavy" && taken.includes("heavy")) return "no_heavy_twice";
  if (action === "swing" && taken.includes("swing")) return "once_a_turn";
  return null;
}

export const legalActions = (b: Board, edges: readonly Edge[] = [], taken: readonly Action[] = []) =>
  ACTIONS.filter((a) => whyNot(b, a, edges, taken) === null);

export type Tag =
  | { kind: "guarded" }
  | { kind: "ropes" }
  | { kind: "open" }
  | { kind: "counter" }
  | { kind: "counter_ready" }
  | { kind: "flow" }
  | { kind: "combo"; combo: NamedCombo }
  | { kind: "guard_broken" }
  | { kind: "tied" }
  | { kind: "bleeding" }
  | { kind: "bandaged" }
  | { kind: "blinded" }
  | { kind: "drained" }
  | { kind: "finisher" }
  | { kind: "whiff" }
  | { kind: "parried" }
  | { kind: "swapped" }
  | { kind: "momentum" }
  | { kind: "surge" }
  | { kind: "trapped" };

export interface Step {
  side: Side;
  action: Action;
  damage: number; // to the other fighter
  selfDamage: number; // to the fighter who acted (walking into a trap)
  tags: Tag[];
  narration: string; // {A}/{B} placeholders
  after: Board;
}

function cloneF(f: Fighter): Fighter {
  return { ...f, chain: f.chain.slice() };
}
function cloneB(b: Board): Board {
  return { a: cloneF(b.a), b: cloneF(b.b), toMove: b.toMove, turn: b.turn };
}

/** Start-of-turn upkeep for the fighter about to move: breath back, guard and openness wear off. */
export function beginTurn(b: Board, edges: readonly Edge[] = []): Board {
  const n = cloneB(b);
  const me = n[n.toMove];
  if (n.turn > 1) me.stamina = Math.min(RING.maxStamina, me.stamina + regenOf(edges));
  if (me.bleed > 0) {
    me.hp = Math.max(1, me.hp - BLEED.damage); // a cut wears you down; it doesn't knock you out
    me.bleed -= 1;
  }
  me.guard = false;
  me.parry = false;
  me.open = false;
  return n;
}

/**
 * Apply one action for the fighter to move. Assumes beginTurn has run for this
 * turn and the action is legal (throws otherwise). Never mutates its input.
 */
export function applyAction(
  b: Board,
  action: Action,
  edgesMe: readonly Edge[] = [],
  edgesThem: readonly Edge[] = [],
  taken: readonly Action[] = [],
  theirTrap?: Action | null,
): Step {
  const why = whyNot(b, action, edgesMe, taken);
  if (why) throw new Error(`illegal action ${action}: ${why}`);
  const n = cloneB(b);
  const side = n.toMove;
  const me = n[side];
  const them = n[other(side)];
  const dir = Math.sign(them.pos - me.pos);
  const tags: Tag[] = [];
  let damage = 0;
  me.stamina -= costOf(action, edgesMe);

  // Their trap: if it was set for exactly this, it springs. The action does nothing, it hurts, and the turn is over.
  if (them.trap && theirTrap && theirTrap === action) {
    them.trap = false;
    me.hp = Math.max(0, me.hp - RING.trapDamage);
    tags.push({ kind: "trapped" });
    return { side, action, damage: 0, selfDamage: RING.trapDamage, tags, narration: `${side === "a" ? "{A}" : "{B}"} walks right into the trap.`, after: n };
  }

  if (action === "surge") {
    me.momentum = 0;
    tags.push({ kind: "surge" });
    return { side, action, damage: 0, selfDamage: 0, tags, narration: narrate(side, action, 0, tags), after: n };
  }

  if (action !== "advance" && action !== "retreat" && action !== "charge" && (BASIC_ACTIONS as readonly string[]).includes(action)) {
    me.chain.push(action);
    if (me.chain.length > 3) me.chain.shift();
  }

  switch (action) {
    case "advance":
      me.pos += dir;
      break;
    case "retreat":
      me.pos -= dir;
      break;
    case "shove":
      them.pos += dir;
      if (them.guard) { them.guard = false; them.parry = false; tags.push({ kind: "guard_broken" }); }
      break;
    case "feint":
      if (them.guard) {
        them.guard = false;
        them.parry = false;
        them.stamina = Math.max(0, them.stamina - 2);
        tags.push({ kind: "guard_broken" }, { kind: "drained" });
      } else tags.push({ kind: "whiff" });
      break;
    case "block":
      me.guard = true;
      if (me.bleed > 0) { me.bleed = 0; tags.push({ kind: "bandaged" }); } // covering up stops the bleeding
      if (!edgesMe.includes("iron_guard")) me.stamina = Math.min(RING.maxStamina, me.stamina + 1);
      break;
    case "sand":
      me.sandUsed = true;
      them.blind = true;
      tags.push({ kind: "blinded" });
      break;
    case "rest":
      me.stamina = Math.min(RING.maxStamina, me.stamina + 3);
      break;
    case "parry":
      me.guard = true;
      me.parry = true;
      break;
    case "strike":
    case "heavy":
    case "grapple":
    case "long_jab":
    case "throw":
    case "charge":
    case "stab":
    case "swing": {
      if (action === "charge") me.pos = them.pos - dir; // rush in next to them
      const guardedHit = them.guard && ACTION_INFO[action].guarded !== null;
      let d = guardedHit ? guardedDamage(action, edgesMe, edgesThem, them.parry) : baseDamage(action, edgesMe);
      if (guardedHit) tags.push({ kind: them.parry && action !== "heavy" ? "parried" : "guarded" });
      if (action === "grapple" || action === "throw") {
        if (them.guard) tags.push({ kind: "guard_broken" });
        them.guard = false;
        them.parry = false;
      }
      if (action === "grapple") {
        them.tied = true;
        tags.push({ kind: "tied" });
      }
      if (action === "throw") {
        const mine = me.pos;
        me.pos = them.pos;
        them.pos = mine;
        tags.push({ kind: "swapped" });
      }
      if (guardedHit && (action === "heavy" || them.parry)) {
        // A heavy soaked by a guard, or anything caught on a parry, hands them a counter and a point of momentum.
        them.counter = true;
        them.momentum = Math.min(RING.maxMomentum, them.momentum + 1);
        tags.push({ kind: "counter_ready" });
      }
      if (d > 0) {
        if (onRopes(them)) { d += RING.ropesBonus * (edgesMe.includes("ropes_week") ? 2 : 1); tags.push({ kind: "ropes" }); }
        if (them.open) { d += RING.openBonus; them.open = false; tags.push({ kind: "open" }); }
        if (taken.some((t) => t === "strike" || t === "heavy" || t === "grapple")) {
          d += RING.flowBonus;
          tags.push({ kind: "flow" });
        }
        if (edgesMe.includes("finisher")) {
          if (them.hp <= them.maxHp * 0.25) { d += 3; tags.push({ kind: "finisher" }); }
        }
        const combo = namedComboFor(me.chain);
        if (combo && !guardedHit) { d += RING.comboBonus; tags.push({ kind: "combo", combo }); }
        if (me.counter) {
          d += Math.floor(d * counterShareOf(edgesMe));
          me.counter = false;
          tags.push({ kind: "counter" });
        }
      }
      if (!guardedHit && d >= RING.momentumHit && me.momentum < RING.maxMomentum) {
        me.momentum += 1;
        tags.push({ kind: "momentum" });
      }
      if (action === "heavy" || action === "swing") me.open = true; // a big swing leaves you open until your next turn
      if (action === "stab" && !guardedHit && d > 0) {
        them.bleed = BLEED.turns; // a fresh cut restarts the clock; cuts don't stack
        tags.push({ kind: "bleeding" });
      }
      damage = d;
      them.hp = Math.max(0, them.hp - d);
      break;
    }
  }
  return { side, action, damage, selfDamage: 0, tags, narration: narrate(side, action, damage, tags), after: n };
}

/**
 * End the mover's turn: their tie-up wears off, the other fighter's trap (if
 * it didn't spring) is gone, and if they set a trap of their own it's armed.
 */
export function endTurn(b: Board, setTrap = false): Board {
  const n = cloneB(b);
  const me = n[n.toMove];
  me.tied = false;
  me.blind = false; // the sand only costs one turn
  // A counter you didn't use on your turn is gone.
  me.counter = false;
  n[other(n.toMove)].trap = false;
  if (setTrap && !me.trapUsed) {
    me.trap = true;
    me.trapUsed = true;
  }
  n.toMove = other(n.toMove);
  n.turn += 1;
  return n;
}

export type Outcome =
  | { over: false }
  | { over: true; winner: Side | null; reason: "knockout" | "decision" };

export function outcomeOf(b: Board): Outcome {
  if (b.a.hp <= 0) return { over: true, winner: "b", reason: "knockout" };
  if (b.b.hp <= 0) return { over: true, winner: "a", reason: "knockout" };
  if (b.turn > RING.maxTurns) {
    const pa = b.a.hp / b.a.maxHp, pb = b.b.hp / b.b.maxHp;
    if (Math.abs(pa - pb) < 1e-9) return { over: true, winner: null, reason: "decision" };
    return { over: true, winner: pa > pb ? "a" : "b", reason: "decision" };
  }
  return { over: false };
}

export interface TurnResult {
  steps: Step[];
  after: Board;
  outcome: Outcome;
  landed: NamedCombo | null;
}

/**
 * Play a whole turn for the fighter to move: upkeep, each action in order,
 * then hand over. Stops early on a knockout. Throws on an illegal plan.
 */
export interface TurnOptions {
  /** Set your one trap at the end of this turn, for this action (hidden from them). */
  setTrap?: Action | null;
  /** What the other fighter's armed trap is set for, if anything. Only the server knows. */
  theirTrap?: Action | null;
}

export function playTurn(
  b: Board,
  plan: readonly Action[],
  edgesMe: readonly Edge[] = [],
  edgesThem: readonly Edge[] = [],
  opts: TurnOptions = {},
): TurnResult {
  if (plan.length < 1) throw new Error("a turn needs at least one action");
  if (opts.setTrap && (!TRAPPABLE.includes(opts.setTrap) || b[b.toMove].trapUsed)) throw new Error("can't set that trap");
  let cur = beginTurn(b, edgesMe);
  const steps: Step[] = [];
  let landed: NamedCombo | null = null;
  for (let i = 0; i < plan.length; i++) {
    const s = applyAction(cur, plan[i], edgesMe, edgesThem, plan.slice(0, i), opts.theirTrap);
    steps.push(s);
    cur = s.after;
    const c = s.tags.find((t) => t.kind === "combo");
    if (c && c.kind === "combo") landed = c.combo;
    if (cur.a.hp <= 0 || cur.b.hp <= 0) break;
    if (s.tags.some((t) => t.kind === "trapped")) break;
  }
  const next = cur.a.hp <= 0 || cur.b.hp <= 0 ? cur : endTurn(cur, !!opts.setTrap);
  return { steps, after: next, outcome: outcomeOf(next), landed };
}

/** Every legal plan for this turn (one or two actions), for bots and the planner. */
export function legalPlans(b: Board, edgesMe: readonly Edge[] = [], edgesThem: readonly Edge[] = []): Action[][] {
  const start = beginTurn(b, edgesMe);
  const plans: Action[][] = [];
  const walk = (cur: Board, taken: Action[]) => {
    for (const a of legalActions(cur, edgesMe, taken)) {
      const next = [...taken, a];
      if (a !== "surge") plans.push(next);
      if (ACTION_INFO[a].endsTurn) continue;
      const s = applyAction(cur, a, edgesMe, edgesThem, taken);
      if (s.after.a.hp <= 0 || s.after.b.hp <= 0) continue;
      walk(s.after, next);
    }
  };
  walk(start, []);
  return plans;
}

/** A compact fingerprint of a position, for spotting plans that end in the same place. */
export function boardKey(b: Board): string {
  const f = (x: Fighter) =>
    `${x.hp},${x.stamina},${x.pos},${+x.guard}${+x.open}${+x.counter}${+x.tied}${+x.parry}${+x.trap}${+x.trapUsed}${+x.blind}${+x.sandUsed},${x.bleed},${x.momentum},${x.chain.join("")}`;
  return `${f(b.a)}|${f(b.b)}|${b.toMove}${b.turn}`;
}

/**
 * Every distinct place this turn can end: one entry per resulting position,
 * with the first plan that gets there. Much cheaper than legalPlans + playTurn
 * for search, because plans that end the same way are only counted once.
 */
export function turnResults(b: Board, edgesMe: readonly Edge[] = [], edgesThem: readonly Edge[] = []): { plan: Action[]; after: Board }[] {
  const start = beginTurn(b, edgesMe);
  const seen = new Set<string>();
  const out: { plan: Action[]; after: Board }[] = [];
  const walk = (cur: Board, taken: Action[]) => {
    for (const a of legalActions(cur, edgesMe, taken)) {
      const next = [...taken, a];
      const s = applyAction(cur, a, edgesMe, edgesThem, taken);
      const ko = s.after.a.hp <= 0 || s.after.b.hp <= 0;
      if (a !== "surge") {
        const end = ko ? s.after : endTurn(s.after);
        const key = boardKey(end);
        if (!seen.has(key)) {
          seen.add(key);
          out.push({ plan: next, after: end });
        }
      }
      if (!ko && !ACTION_INFO[a].endsTurn) walk(s.after, next);
    }
  };
  walk(start, []);
  return out;
}

export function isPlan(v: unknown): v is Action[] {
  return Array.isArray(v) && v.length >= 1 && v.length <= RING.actionsPerTurn + 2 && v.every((x) => (ACTIONS as readonly string[]).includes(x as string));
}

/* ------------------------------------------------------------------ */
/* Narration                                                           */
/* ------------------------------------------------------------------ */

function narrate(side: Side, action: Action, damage: number, tags: Tag[]): string {
  const me = side === "a" ? "{A}" : "{B}";
  const them = side === "a" ? "{B}" : "{A}";
  const has = (k: Tag["kind"]) => tags.some((t) => t.kind === k);
  const combo = tags.find((t) => t.kind === "combo");
  switch (action) {
    case "advance": return `${me} steps in.`;
    case "retreat": return `${me} steps back.`;
    case "shove": return `${me} shoves ${them} back a step.`;
    case "block": return `${me} covers up.`;
    case "rest": return `${me} drops their hands and breathes.`;
    case "feint": return has("guard_broken") ? `${me} shows a shot. ${them} flinches, the guard drops and it costs them.` : `${me} feints at nothing. ${them} doesn't bite.`;
    case "strike": return has("guarded") ? `${me} jabs into the guard. ${damage ? `Just ${damage} gets through.` : "Nothing gets through."}` : `${me} lands a clean strike${has("ropes") ? " against the ropes" : ""}.${combo ? ` ${label(combo)}!` : ""}`;
    case "heavy": return has("guarded") ? `${me} unloads into the guard. ${them} eats it on the arms and sees the opening.` : `${me} lands a heavy one${has("open") ? " into the opening" : ""}${has("ropes") ? " on the ropes" : ""}.${combo ? ` ${label(combo)}!` : ""}`;
    case "grapple": return `${me} ${has("guard_broken") ? "walks through the guard and " : ""}ties ${them} up.${combo ? ` ${label(combo)}!` : ""}`;
    case "long_jab": return has("guarded") || has("parried") ? `${me} pokes at the guard from range.` : `${me} catches ${them} with a long jab.`;
    case "throw": return `${me} throws ${them} and they trade places.`;
    case "parry": return `${me} sets for the parry.`;
    case "charge": return has("guarded") || has("parried") ? `${me} charges into the guard.` : `${me} charges in and connects.`;
    case "surge": return `${me} surges: one more action.`;
    case "stab": return has("guarded") ? `${me} jabs the knife at the guard.` : `${me} gets the knife in. ${them} is bleeding.`;
    case "swing": return has("guarded") ? `${me} swings the stick into the guard.` : `${me} cracks ${them} with the stick from range.`;
    case "sand": return `${me} throws sand in ${them}'s eyes.`;
  }
}

function label(t: Tag) {
  return t.kind === "combo" ? NAMED_COMBOS[t.combo].label : "";
}

export function fillNarration(text: string, nameA: string, nameB: string) {
  return text.replaceAll("{A}", nameA).replaceAll("{B}", nameB);
}
