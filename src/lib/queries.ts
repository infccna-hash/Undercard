import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Fight, Profile } from "@/lib/types";
import { toMoveOf } from "@/lib/game/fight-service";

export async function profilesById(db: SupabaseClient, ids: string[]) {
  const unique = [...new Set(ids)].filter(Boolean);
  if (!unique.length) return new Map<string, Profile>();
  const { data } = await db.from("profiles").select("*").in("id", unique);
  return new Map((data as Profile[] | null)?.map((p) => [p.id, p]) ?? []);
}

/** Fight ids where it's the other fighter's move, so the viewer is waiting. */
export async function lockedInFightIds(_db: SupabaseClient, fights: Fight[], viewerId?: string) {
  return new Set(
    fights
      .filter((f) => f.status === "active")
      .filter((f) => {
        const side = f.challenger_id === viewerId ? "a" : f.opponent_id === viewerId ? "b" : null;
        return side !== null && toMoveOf(f) !== side;
      })
      .map((f) => f.id),
  );
}

export async function fightsFor(db: SupabaseClient, userId: string, limit = 50) {
  const { data } = await db
    .from("fights")
    .select("*")
    .or(`challenger_id.eq.${userId},opponent_id.eq.${userId}`)
    .order("last_action_at", { ascending: false })
    .limit(limit);
  return (data as Fight[] | null) ?? [];
}
