import { ACTION_INFO, RING, onRopes, other, type Board, type Side } from "./ring.ts";
import type { Key } from "@/lib/i18n/dict";

/**
 * The coach in your first fights: one tip for the position in front of you,
 * most urgent first. Pure, so the planner can call it on every change.
 */
/** `learner`: Surge isn't offered yet, so never point at it. */
export function coachTip(b: Board, side: Side, learner = false): Key {
  const me = b[side], them = b[other(side)];
  const d = Math.abs(me.pos - them.pos);
  if (them.trap) return "coach.trap";
  if (me.counter) return "coach.counter";
  if (!learner && me.momentum >= RING.maxMomentum) return "coach.surge";
  if (them.parry && d <= 2) return "coach.parry";
  if (them.open && d <= 2) return "coach.open";
  if (onRopes(me) && d === 1) return "coach.meRopes";
  if (them.guard && d === 1) return "coach.guardClose";
  if (them.guard && d === 2) return "coach.guardFar";
  if (onRopes(them) && d <= 2) return "coach.theyRopes";
  if (me.stamina < ACTION_INFO.strike.cost + 1) return "coach.tired";
  if (d > 2 && b.turn <= 4) return "coach.start";
  if (d === 1 && !them.guard) return "coach.close";
  return "coach.default";
}
