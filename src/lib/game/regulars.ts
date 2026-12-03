import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";

/** Your regulars: a short list of people you fight often, one tap from a rematch. */
export const MAX_REGULARS = 20;

export async function regularsOf(userId: string): Promise<Profile[]> {
  const db = createAdminClient();
  const { data } = await db.from("regulars").select("fighter_id, created_at").eq("user_id", userId).order("created_at", { ascending: true });
  const ids = ((data ?? []) as { fighter_id: string }[]).map((r) => r.fighter_id);
  if (!ids.length) return [];
  const { data: ps } = await db.from("profiles").select("*").in("id", ids);
  const byId = new Map(((ps ?? []) as Profile[]).map((p) => [p.id, p]));
  return ids.map((id) => byId.get(id)).filter((p): p is Profile => !!p);
}

export async function isRegular(userId: string, fighterId: string) {
  const { data } = await createAdminClient().from("regulars").select("fighter_id").eq("user_id", userId).eq("fighter_id", fighterId).maybeSingle();
  return !!data;
}

export async function setRegular(me: Profile, fighterId: string, on: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = createAdminClient();
  if (!on) {
    await db.from("regulars").delete().eq("user_id", me.id).eq("fighter_id", fighterId);
    return { ok: true };
  }
  if (fighterId === me.id) return { ok: false, error: "You're always on your own list." };
  const { count } = await db.from("regulars").select("fighter_id", { count: "exact", head: true }).eq("user_id", me.id);
  if ((count ?? 0) >= MAX_REGULARS) return { ok: false, error: `Your list holds ${MAX_REGULARS}. Drop someone first.` };
  const { data: p } = await db.from("profiles").select("is_house").eq("id", fighterId).maybeSingle<Pick<Profile, "is_house">>();
  if (!p || p.is_house) return { ok: false, error: "House fighters live in the gym." };
  await db.from("regulars").insert({ user_id: me.id, fighter_id: fighterId });
  return { ok: true };
}
