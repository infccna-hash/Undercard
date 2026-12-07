/**
 * The Wall: rules that don't need the database. Posts and comments follow
 * the Locker Room's filter (no links, contact details or payment handles),
 * and the crowd's five faces are the only reactions.
 */
import { messageProblem } from "./locker-rules";

export { MESSAGE_MAX as POST_MAX } from "./locker-rules";

/** Reports from this many different fighters hide a post or comment until a moderator looks. */
export const WALL_HIDE_AT = 3;
/** Posts per page of the wall. */
export const WALL_PAGE = 24;

export const WALL_REACTIONS = ["fire", "wow", "clap", "laugh", "skull"] as const;
export type WallReaction = (typeof WALL_REACTIONS)[number];
export const isWallReaction = (v: unknown): v is WallReaction => typeof v === "string" && (WALL_REACTIONS as readonly string[]).includes(v);
export const REACTION_FACE: Record<WallReaction, string> = { fire: "🔥", wow: "😱", clap: "👏", laugh: "😂", skull: "💀" };

/** Why a post or comment can't go up, or null if it can. Same rules as the Locker Room. */
export function wallTextProblem(raw: string): string | null {
  const why = messageProblem(raw);
  return why ? why.replace("in the locker room", "on the wall").replace("out of the locker room", "off the wall").replace("in here", "on the wall").replace("off the chat", "off the wall") : null;
}

/**
 * Where each comment dot sits on the ring around a post, as fractions of the
 * box (0..1), clockwise from the top. At least `minSlots` slots, so one or
 * two comments don't sit opposite each other like a dumbbell.
 */
export function orbitSlots(count: number, minSlots = 8) {
  const n = Math.max(count, minSlots);
  return Array.from({ length: count }, (_, k) => {
    const a = -Math.PI / 2 + (k * 2 * Math.PI) / n;
    return { x: 0.5 + 0.45 * Math.cos(a), y: 0.5 + 0.45 * Math.sin(a) };
  });
}
