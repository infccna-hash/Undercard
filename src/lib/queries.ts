import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Fight, Profile } from "@/lib/types";

export async function profilesById(db: SupabaseClient, ids: string[]) {
  const unique = [...new Set(ids)].filter(Boolean);
  if (!unique.length) return new Map<string, Profile>();
  const { data } = await db.from("profiles").select("*").in("id", unique);
  return new Map((data as Profile[] | null)?.map((p) => [p.id, p]) ?? []);
}

/** Fight ids where the viewer has already locked in the current round (RLS only returns own moves). */
export async function lockedInFightIds(db: SupabaseClient, fights: Fight[]) {
  const active = fights.filter((f) => f.status === "active");
  if (!active.length) return new Set<string>();
  const { data } = await db
    .from("fight_moves")
    .select("fight_id, round")
    .in("fight_id", active.map((f) => f.id));
  const current = new Map(active.map((f) => [f.id, f.current_round]));
  return new Set((data ?? []).filter((m) => current.get(m.fight_id) === m.round).map((m) => m.fight_id));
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
