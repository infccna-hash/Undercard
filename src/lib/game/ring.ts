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

export const ACTIONS = ["advance", "retreat", "strike", "heavy", "grapple", "feint", "shove", "block", "rest"] as const;
export type Action = (typeof ACTIONS)[number];
export type Side = "a" | "b";

export const RING = {
  squares: 7,
  startA: 1,
  startB: 5,
  actionsPerTurn: 2,
  maxStamina: 10,
  regen: 2, // at the start of your turn
  maxTurns: 20, // ten each, then a decision
  ropesBonus: 4,
  openBonus: 6,
  flowBonus: 3, // second landed hit in one turn
  comboBonus: 6,
  counterShare: 0.5,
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
};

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
export type Edge = Skill | RuleKey;

export function costOf(action: Action, edges: readonly Edge[] = []): number {
  let c: number = ACTION_INFO[action].cost;
  if (action === "grapple" && edges.includes("cheap_grapple")) c -= 1;
  if (action === "feint" && edges.includes("cheap_feint")) c = 0;
  if (action === "retreat" && (edges.includes("slippery") || edges.includes("footwork_week"))) c = 0;
  if (action === "strike" && edges.includes("quick_jab")) c -= 1;
  if (action === "heavy" && edges.includes("heavy_hands")) c += 1;
  if (action === "grapple" && edges.includes("clinch_master")) c += 1;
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
  if (action === "heavy" && edges.includes("heavy_hands")) d += 4;
  if (action === "grapple" && edges.includes("clinch_master")) d += 3;
  if (action === "strike" && edges.includes("quick_jab")) d -= 2;
  return d;
}

function guardedDamage(action: Action, edgesAtk: readonly Edge[], edgesDef: readonly Edge[]): number {
  const g = ACTION_INFO[action].guarded ?? 0;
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
}

export interface Board {
  a: Fighter;
  b: Fighter;
  toMove: Side;
  turn: number; // 1-based: the turn being played now
}

export const other = (s: Side): Side => (s === "a" ? "b" : "a");

export function newFighter(maxHp: number, pos: number): Fighter {
  return { hp: maxHp, maxHp, stamina: RING.maxStamina, pos, guard: false, open: false, counter: false, tied: false, chain: [] };
}

export function newBoard(maxHpA: number, maxHpB: number): Board {
  return { a: newFighter(maxHpA, RING.startA), b: newFighter(maxHpB, RING.startB), toMove: "a", turn: 1 };
}

export const distance = (b: Board) => Math.abs(b.a.pos - b.b.pos);
export const onRopes = (f: Fighter) => f.pos === 0 || f.pos === RING.squares - 1;

/** How many actions this turn allows. The fighter who opens the fight only gets one on their first turn. */
export const actionsThisTurn = (b: Board) => (b.turn === 1 ? 1 : RING.actionsPerTurn);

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
  | "no_heavy_twice";

/** Why an action can't be taken right now, or null if it can. */
export function whyNot(b: Board, action: Action, edges: readonly Edge[] = [], taken: readonly Action[] = []): Why | null {
  const me = b[b.toMove];
  const them = b[other(b.toMove)];
  const d = Math.abs(me.pos - them.pos);
  if (taken.length >= actionsThisTurn(b) || taken.some((t) => ACTION_INFO[t].endsTurn)) return "turn_over";
  if (me.stamina < costOf(action, edges)) return "stamina";
  const reach = ACTION_INFO[action].reach;
  if (reach !== null && d > reach) return "reach";
  const dir = Math.sign(them.pos - me.pos);
  if (action === "advance" && d <= 1) return "blocked_square";
  if (action === "retreat") {
    if (me.tied) return "tied";
    const to = me.pos - dir;
    if (to < 0 || to >= RING.squares) return "ropes";
  }
  if (action === "shove" && onRopes(them)) return "pinned";
  if (action === "heavy" && taken.includes("heavy")) return "no_heavy_twice";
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
  | { kind: "drained" }
  | { kind: "finisher" }
  | { kind: "whiff" };

export interface Step {
  side: Side;
  action: Action;
  damage: number; // to the other fighter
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
  me.guard = false;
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

  if (action !== "advance" && action !== "retreat") {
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
      if (them.guard) { them.guard = false; tags.push({ kind: "guard_broken" }); }
      break;
    case "feint":
      if (them.guard) {
        them.guard = false;
        them.stamina = Math.max(0, them.stamina - 2);
        tags.push({ kind: "guard_broken" }, { kind: "drained" });
      } else tags.push({ kind: "whiff" });
      break;
    case "block":
      me.guard = true;
      if (!edgesMe.includes("iron_guard")) me.stamina = Math.min(RING.maxStamina, me.stamina + 1);
      break;
    case "rest":
      me.stamina = Math.min(RING.maxStamina, me.stamina + 3);
      break;
    case "strike":
    case "heavy":
    case "grapple": {
      const guardedHit = them.guard && ACTION_INFO[action].guarded !== null;
      let d = guardedHit ? guardedDamage(action, edgesMe, edgesThem) : baseDamage(action, edgesMe);
      if (guardedHit) tags.push({ kind: "guarded" });
      if (action === "grapple") {
        if (them.guard) tags.push({ kind: "guard_broken" });
        them.guard = false;
        them.tied = true;
        tags.push({ kind: "tied" });
      }
      if (action === "heavy" && guardedHit) {
        them.counter = true;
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
          if (them.hp <= them.maxHp * 0.3) { d += 4; tags.push({ kind: "finisher" }); } else d -= 1;
        }
        const combo = namedComboFor(me.chain);
        if (combo && !guardedHit) { d += RING.comboBonus; tags.push({ kind: "combo", combo }); }
        if (me.counter) {
          d += Math.floor(d * counterShareOf(edgesMe));
          me.counter = false;
          tags.push({ kind: "counter" });
        }
      }
      if (action === "heavy") me.open = true;
      damage = d;
      them.hp = Math.max(0, them.hp - d);
      break;
    }
  }
  return { side, action, damage, tags, narration: narrate(side, action, damage, tags), after: n };
}

/** End the mover's turn: their tie-up wears off, the other fighter is up. */
export function endTurn(b: Board): Board {
  const n = cloneB(b);
  n[n.toMove].tied = false;
  // A counter you didn't use on your turn is gone.
  n[n.toMove].counter = false;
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
export function playTurn(b: Board, plan: readonly Action[], edgesMe: readonly Edge[] = [], edgesThem: readonly Edge[] = []): TurnResult {
  if (plan.length < 1) throw new Error("a turn needs at least one action");
  let cur = beginTurn(b, edgesMe);
  const steps: Step[] = [];
  let landed: NamedCombo | null = null;
  for (let i = 0; i < plan.length; i++) {
    const s = applyAction(cur, plan[i], edgesMe, edgesThem, plan.slice(0, i));
    steps.push(s);
    cur = s.after;
    const c = s.tags.find((t) => t.kind === "combo");
    if (c && c.kind === "combo") landed = c.combo;
    if (cur.a.hp <= 0 || cur.b.hp <= 0) break;
  }
  const next = cur.a.hp <= 0 || cur.b.hp <= 0 ? cur : endTurn(cur);
  return { steps, after: next, outcome: outcomeOf(next), landed };
}

/** Every legal plan for this turn (one or two actions), for bots and the planner. */
export function legalPlans(b: Board, edgesMe: readonly Edge[] = [], edgesThem: readonly Edge[] = []): Action[][] {
  const start = beginTurn(b, edgesMe);
  const plans: Action[][] = [];
  const max = actionsThisTurn(b);
  for (const a1 of legalActions(start, edgesMe)) {
    plans.push([a1]);
    if (max < 2 || ACTION_INFO[a1].endsTurn) continue;
    const s1 = applyAction(start, a1, edgesMe, edgesThem, []);
    if (s1.after.a.hp <= 0 || s1.after.b.hp <= 0) continue;
    for (const a2 of legalActions(s1.after, edgesMe, [a1])) plans.push([a1, a2]);
  }
  return plans;
}

export function isPlan(v: unknown): v is Action[] {
  return Array.isArray(v) && v.length >= 1 && v.length <= RING.actionsPerTurn && v.every((x) => (ACTIONS as readonly string[]).includes(x as string));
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
  }
}

function label(t: Tag) {
  return t.kind === "combo" ? NAMED_COMBOS[t.combo].label : "";
}

export function fillNarration(text: string, nameA: string, nameB: string) {
  return text.replaceAll("{A}", nameA).replaceAll("{B}", nameB);
}
