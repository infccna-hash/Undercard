/**
 * The Stairwell: the club's wall. Every post (a mark) is one turn of a real
 * fight, frozen before the mover acted. Others answer with what they'd have
 * played; the engine grades every answer the same way. Pure rules only.
 */
import { endTurn, legalPlans, newBoard, normalizeFighter, type Action, type Board, type Side } from "./ring";
import { planValue } from "./ring-ai";
import type { Edge } from "./ring";

/** Fixed lines a mark can carry, so the club keeps one voice and nothing needs moderating. */
export const CAPTIONS = {
  read_it: "Read that coming?",
  what_now: "What would you have done?",
  proud: "Best turn I've played.",
  regret: "I'd play this one differently now.",
  lucky: "Got away with one here.",
  turned: "This is where it turned.",
  study: "Study this one.",
  your_move: "Your move.",
} as const;
export type CaptionKey = keyof typeof CAPTIONS;
export const isCaption = (v: unknown): v is CaptionKey => typeof v === "string" && v in CAPTIONS;

/** A mark goes faint after this many days, unless it was carved. */
export const FADE_DAYS = 7;
/** Answers from this many different fighters carve a mark: it stays on the poster's profile for good. */
export const CARVE_AT = 5;
/** Answers from accounts with fewer real fights than this don't count toward carving (no alt farms). */
export const CARVE_MIN_FIGHTS = 3;

export const isFaded = (m: { created_at: string; carved_at: string | null }, now = Date.now()) =>
  !m.carved_at && now - Date.parse(m.created_at) > FADE_DAYS * 86_400_000;

/** Turns are puzzles without traps: an armed trap is a secret the wall can't show. */
export const noTraps = (b: Board): Board => ({
  ...b,
  a: { ...normalizeFighter(b.a), trap: false, trapUsed: true },
  b: { ...normalizeFighter(b.b), trap: false, trapUsed: true },
});

export interface RoundBeat {
  turn: number | null;
  beat?: number | null;
  round: number;
  actor: Side | null;
  move_a: string;
  move_b: string;
  board: unknown;
}

export interface TurnSnapshot {
  turn: number;
  side: Side;
  board: Board;
  played: Action[];
}

/**
 * The board at the start of every turn of a fight, from its logged beats:
 * the last beat of the turn before, with that turn ended. Turn 1 starts from
 * the opening position. Fights from before the ring (no actor) give nothing.
 */
export function turnSnapshots(maxHp: { a: number; b: number }, rounds: RoundBeat[]): TurnSnapshot[] {
  const byTurn = new Map<number, RoundBeat[]>();
  for (const r of rounds) {
    if (!r.actor || r.turn == null) return [];
    byTurn.set(r.turn, [...(byTurn.get(r.turn) ?? []), r]);
  }
  const turns = [...byTurn.keys()].sort((x, y) => x - y);
  const out: TurnSnapshot[] = [];
  let start: Board = newBoard(maxHp.a, maxHp.b);
  for (const t of turns) {
    const beats = byTurn.get(t)!.sort((x, y) => x.round - y.round);
    const side = beats[0].actor!;
    if (start.turn !== t || start.toMove !== side) return out; // the log and the board disagree: stop here
    out.push({ turn: t, side, board: noTraps(start), played: beats.map((b) => (side === "a" ? b.move_a : b.move_b) as Action) });
    const last = beats[beats.length - 1].board as Board | null;
    if (!last) return out;
    const after = { ...last, a: normalizeFighter(last.a), b: normalizeFighter(last.b) };
    if (after.a.hp <= 0 || after.b.hp <= 0) return out;
    start = endTurn(after);
  }
  return out;
}

export type Grade = "best" | "sharp" | "solid" | "off";

export const GRADE_LABEL: Record<Grade, string> = {
  best: "Best line",
  sharp: "Sharp",
  solid: "Solid",
  off: "Off the mark",
};

/**
 * Grades a plan from a board by where it ranks among every legal plan, with
 * the engine looking at the mover's turn and the best reply to it. Best is
 * as good as the top plan; sharp is in the top tenth; solid in the top half.
 */
export function gradePlan(board: Board, plan: readonly Action[], edges: Record<Side, readonly Edge[]>) {
  const me = board.toMove;
  const all = legalPlans(board, edges[me], edges[me === "a" ? "b" : "a"]);
  const key = (p: readonly Action[]) => p.join("+");
  if (!all.some((p) => key(p) === key(plan))) return null;
  const scored = all.map((p) => ({ plan: p, v: planValue(board, p, 2, edges) })).sort((x, y) => y.v - x.v);
  const mine = scored.find((s) => key(s.plan) === key(plan))!;
  const top = scored[0].v;
  const better = scored.filter((s) => s.v > mine.v + 1e-9).length;
  const share = better / scored.length;
  const grade: Grade = mine.v >= top - 1e-9 ? "best" : share < 0.1 ? "sharp" : share < 0.5 ? "solid" : "off";
  return { grade, best: scored[0].plan, rank: better + 1, of: scored.length };
}
