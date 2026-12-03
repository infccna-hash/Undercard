/**
 * Pure: drama.test.ts. Used by the arena's replay.
 */
import { RING, type Board, type Side } from "./ring.ts";

/** The bits of a replay step this needs. */
export interface DramaStep {
  actor: Side;
  board: Board;
}

export type Drama = "desperate" | "exhausted" | "cornered" | "comeback" | "lead";

/**
 * The moments worth shouting about on this beat, from the boards alone:
 * someone drops into the last fifth of their health, empties their tank, gets
 * pinned on the ropes, or the lead changes hands (a comeback if they'd been
 * well behind). Who it's about rides along.
 */
export function dramaFor(steps: DramaStep[], frame: number, start: Board | null): { kind: Drama; side: Side } | null {
  const cur = steps[frame];
  const prev = frame > 0 ? steps[frame - 1].board : start;
  if (!cur || !prev) return null;
  const me = cur.actor, them: Side = me === "a" ? "b" : "a";
  const share = (b: Board, s: Side) => b[s].hp / b[s].maxHp;
  const now = cur.board;
  if (share(prev, them) > 0.2 && share(now, them) <= 0.2 && now[them].hp > 0) return { kind: "desperate", side: them };
  if (share(prev, me) > 0.2 && share(now, me) <= 0.2 && now[me].hp > 0) return { kind: "desperate", side: me };
  const lead = (b: Board) => share(b, me) - share(b, them);
  if (lead(prev) < 0 && lead(now) >= 0 && now[them].hp > 0) {
    let worst = 0;
    for (let i = 0; i <= frame; i++) worst = Math.min(worst, lead(i > 0 ? steps[i - 1].board : (start ?? steps[0].board)));
    return { kind: worst <= -0.3 ? "comeback" : "lead", side: me };
  }
  const roped = (b: Board, s: Side) => b[s].pos === 0 || b[s].pos === RING.squares - 1;
  if (!roped(prev, them) && roped(now, them)) return { kind: "cornered", side: them };
  if (prev[me].stamina > 0 && now[me].stamina === 0) return { kind: "exhausted", side: me };
  return null;
}

