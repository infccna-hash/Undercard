/**
 * The Floor: every unfinished fight in one place. Pure helpers, shared by the
 * page and its tests.
 */
import type { Fight } from "@/lib/types";

type Bars = Pick<Fight, "a_hp" | "a_max_hp" | "b_hp" | "b_max_hp">;

/** How far apart the two fighters are, 0 (dead level) to 1 (one untouched, one down). */
export function healthGap(f: Bars) {
  const share = (hp: number | null, max: number | null) => (max && max > 0 ? Math.max(0, hp ?? max) / max : 1);
  return Math.abs(share(f.a_hp, f.a_max_hp) - share(f.b_hp, f.b_max_hp));
}

/**
 * Ringside order: close fights first (they're the ones worth watching), quick
 * fights before slow ones at the same gap, then the latest action first.
 */
export function ringsideOrder<F extends Bars & Pick<Fight, "quick" | "last_action_at">>(fights: F[]): F[] {
  const step = (f: F) => Math.round(healthGap(f) * 10); // tenths: 0.04 and 0.06 count as equally close
  return [...fights].sort(
    (x, y) =>
      step(x) - step(y) ||
      Number(y.quick) - Number(x.quick) ||
      Date.parse(y.last_action_at) - Date.parse(x.last_action_at),
  );
}

/** Real fights someone walked out of: forfeits in live or card fights. */
export function isWalkout(f: Pick<Fight, "status" | "end_reason" | "mode">) {
  return f.status === "finished" && f.end_reason === "forfeit" && (f.mode === "live" || f.mode === "card");
}

/** Who walked: the side that didn't win a forfeit. */
export function walkerOf(f: Pick<Fight, "winner_id" | "challenger_id" | "opponent_id">) {
  if (!f.winner_id) return null;
  return f.winner_id === f.challenger_id ? f.opponent_id : f.challenger_id;
}
