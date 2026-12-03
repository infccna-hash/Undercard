/**
 * Mind games: simultaneous fights. Both fighters lock in their turn without
 * seeing the other's, then it's revealed and played out.
 *
 * Resolution stays inside the ordinary rules: whoever has the initiative plays
 * their turn first, then the other plays the turn they committed to, from
 * wherever that left them. An action that no longer works from there (out of
 * reach, no stamina, tied up, the square's taken) swings at air: it costs
 * nothing and does nothing. The initiative swaps every exchange, so neither
 * side keeps it.
 *
 * No traps and no surges here: the hidden plan is the mind game.
 * Pure: exchange.test.ts.
 */
import { applyAction, beginTurn, endTurn, other, outcomeOf, playTurn, whyNot, type Action, type Board, type Edge, type NamedCombo, type Side, type Step, type TurnResult } from "./ring.ts";

/** A turn committed blind: anything that doesn't work any more swings at air. */
export function playBlindTurn(b: Board, plan: readonly Action[], edgesMe: readonly Edge[] = [], edgesThem: readonly Edge[] = []): TurnResult {
  let cur = beginTurn(b, edgesMe);
  const side = cur.toMove;
  const steps: Step[] = [];
  const taken: Action[] = [];
  let landed: NamedCombo | null = null;
  for (const action of plan) {
    if (whyNot(cur, action, edgesMe, taken)) {
      steps.push({ side, action, damage: 0, selfDamage: 0, tags: [{ kind: "whiff" }], narration: `${side === "a" ? "{A}" : "{B}"}'s ${action.replace("_", " ")} finds nothing there.`, after: cur });
      taken.push(action);
      continue;
    }
    const s = applyAction(cur, action, edgesMe, edgesThem, taken);
    steps.push(s);
    taken.push(action);
    cur = s.after;
    const c = s.tags.find((t) => t.kind === "combo");
    if (c && c.kind === "combo") landed = c.combo;
    if (cur.a.hp <= 0 || cur.b.hp <= 0) break;
  }
  const next = cur.a.hp <= 0 || cur.b.hp <= 0 ? cur : endTurn(cur);
  return { steps, after: next, outcome: outcomeOf(next), landed };
}

export interface ExchangeResult {
  first: Side;
  steps: Step[];
  /** Turn number each step belongs to (the first mover's turn, then the second's). */
  turnOf: number[];
  after: Board;
  outcome: TurnResult["outcome"];
  landed: { side: Side; combo: NamedCombo }[];
}

/** Can this plan be locked in? The initiative's plan must work from here; the other's only has to be a real turn of theirs. */
export function exchangePlanProblem(b: Board, side: Side, plan: readonly Action[], edges: Record<Side, readonly Edge[]>): string | null {
  if (plan.length < 1 || plan.length > 2) return "Pick one or two actions.";
  if (plan.includes("surge")) return "No surges in a mind-games fight.";
  const mine: Board = { ...b, toMove: side };
  if (side === b.toMove) {
    let cur = beginTurn(mine, edges[side]);
    const taken: Action[] = [];
    for (const a of plan) {
      const why = whyNot(cur, a, edges[side], taken);
      if (why) return why;
      cur = applyAction(cur, a, edges[side], edges[other(side)], taken).after;
      taken.push(a);
    }
    return null;
  }
  for (const a of plan) if (whyNot(mine, a, edges[side], []) === "not_your_style") return "not_your_style";
  return null;
}

export function playExchange(b: Board, plans: Record<Side, readonly Action[]>, edges: Record<Side, readonly Edge[]>): ExchangeResult {
  const first = b.toMove, second = other(first);
  const t1 = playTurn(b, plans[first], edges[first], edges[second]);
  const landed: ExchangeResult["landed"] = t1.landed ? [{ side: first, combo: t1.landed }] : [];
  if (t1.outcome.over) return { first, steps: t1.steps, turnOf: t1.steps.map(() => b.turn), after: t1.after, outcome: t1.outcome, landed };
  const t2 = playBlindTurn(t1.after, plans[second], edges[second], edges[first]);
  if (t2.landed) landed.push({ side: second, combo: t2.landed });
  // The initiative swaps: the second mover leads the next exchange.
  const after = t2.outcome.over ? t2.after : { ...t2.after, toMove: second };
  return {
    first,
    steps: [...t1.steps, ...t2.steps],
    turnOf: [...t1.steps.map(() => b.turn), ...t2.steps.map(() => b.turn + 1)],
    after,
    outcome: outcomeOf(after),
    landed,
  };
}
