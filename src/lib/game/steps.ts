import type { Action, BeatTag, Board, Side } from "@/lib/game/engine";

/**
 * One logged action, ready to replay.
 *
 * This lives outside `components/arena` on purpose: the arena is a client
 * component, and a server page (the fight page, the public replay) needs to turn
 * logged rows into steps before rendering. Importing the function from the
 * client module made every fight page crash with "stepsFromRows is on the
 * client". Pure data, no JSX, no hooks — safe on both sides.
 */
export interface ArenaStep {
  round: number;
  turn: number;
  beat: number;
  actor: Side;
  action: Action;
  damage: number;
  tags: BeatTag[];
  narration: string;
  board: Board; // right after the action
}

/** Logged rows to replayable steps. Rows from before the ring have no board; they get a stand-in. */
export function stepsFromRows(
  rows: {
    round: number;
    turn: number | null;
    beat: number | null;
    actor: Side | null;
    move_a: string;
    move_b: string;
    damage_to_a: number;
    damage_to_b: number;
    tags: unknown;
    narration: string;
    board: Board | null;
    a_hp: number;
    b_hp: number;
    a_stamina: number;
    b_stamina: number;
  }[],
  fallback: Board,
): ArenaStep[] {
  return rows
    .filter((r) => r.actor)
    .map((r) => ({
      round: r.round,
      turn: r.turn ?? 1,
      beat: r.beat ?? 1,
      actor: r.actor as Side,
      action: (r.actor === "a" ? r.move_a : r.move_b) as Action,
      damage: r.actor === "a" ? r.damage_to_b : r.damage_to_a,
      tags: (Array.isArray(r.tags) ? r.tags : []) as BeatTag[],
      narration: r.narration,
      board: r.board ?? {
        ...fallback,
        a: { ...fallback.a, hp: r.a_hp, stamina: r.a_stamina },
        b: { ...fallback.b, hp: r.b_hp, stamina: r.b_stamina },
      },
    }));
}
