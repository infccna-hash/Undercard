import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { hiddenFrom } from "./safety";
import type { Profile } from "@/lib/types";

/** Who's around right now. The browser pings once a minute while the tab is open. */
export const ONLINE_WINDOW_MS = 2 * 60_000;

export async function touch(userId: string) {
  await createAdminClient().from("profiles").update({ last_seen_at: new Date().toISOString() }).eq("id", userId);
}

export const isOnline = (p: Pick<Profile, "last_seen_at">, now = Date.now()) =>
  !!p.last_seen_at && now - new Date(p.last_seen_at).getTime() < ONLINE_WINDOW_MS;

export async function onlineFighters(excludeId: string, limit = 12) {
  const since = new Date(Date.now() - ONLINE_WINDOW_MS).toISOString();
  const { data } = await createAdminClient()
    .from("profiles")
    .select("*")
    .eq("is_house", false)
    .gt("last_seen_at", since)
    .neq("id", excludeId)
    .order("last_seen_at", { ascending: false })
    .limit(limit + 10);
  const hidden = await hiddenFrom(excludeId);
  return ((data ?? []) as Profile[]).filter((p) => !hidden.has(p.id)).slice(0, limit);
}
