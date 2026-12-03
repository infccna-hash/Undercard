import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";
import { acceptChallenge, createChallenge } from "./fight-service";
import { eitherBlocked } from "./safety";

/**
 * Blitz matchmaking: people who want a live fight right now wait in a queue
 * and get paired with whoever else is waiting. Being in the queue is consent
 * to the fight, so a pairing starts the fight straight away.
 *
 * A place in the queue lasts while the screen keeps checking in (seen_at);
 * someone who closed the page drops out after STALE_SECONDS.
 */
export const STALE_SECONDS = 30;

export type BlitzState = { fightId: string } | { waiting: true; others: number } | { waiting: false };

async function activeBlitz(userId: string): Promise<string | null> {
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const { data } = await createAdminClient()
    .from("fights")
    .select("id")
    .eq("quick", true)
    .eq("status", "active")
    .or(`challenger_id.eq.${userId},opponent_id.eq.${userId}`)
    .gt("accepted_at", since)
    .order("accepted_at", { ascending: false })
    .limit(1);
  return (data?.[0]?.id as string | undefined) ?? null;
}

async function othersWaiting(userId: string): Promise<number> {
  const fresh = new Date(Date.now() - STALE_SECONDS * 1000).toISOString();
  const { count } = await createAdminClient().from("blitz_queue").select("user_id", { count: "exact", head: true }).neq("user_id", userId).gt("seen_at", fresh);
  return count ?? 0;
}

/** Look for a blitz fight: pair up with someone waiting, or start waiting. */
export async function joinBlitz(me: Profile): Promise<BlitzState | { error: string }> {
  const db = createAdminClient();
  const running = await activeBlitz(me.id);
  if (running) return { fightId: running };
  const fresh = new Date(Date.now() - STALE_SECONDS * 1000).toISOString();
  await db.from("blitz_queue").delete().lt("seen_at", fresh);

  const { data: waiting } = await db.from("blitz_queue").select("user_id").neq("user_id", me.id).order("joined_at", { ascending: true }).limit(10);
  for (const row of (waiting ?? []) as { user_id: string }[]) {
    if (await eitherBlocked(me.id, row.user_id)) continue;
    // Claim them: whoever deletes the row gets the pairing.
    const { data: claimed } = await db.from("blitz_queue").delete().eq("user_id", row.user_id).select("user_id");
    if (!claimed?.length) continue;
    const { data: them } = await db.from("profiles").select("*").eq("id", row.user_id).maybeSingle<Profile>();
    if (!them) continue;
    const c = await createChallenge(me, them.handle, { quick: true });
    if (!c.ok || !c.fightId) {
      // Already have an open fight together, or I'm rate limited: put them back.
      await db.from("blitz_queue").insert({ user_id: row.user_id });
      if (!c.ok && /slow|wait a few/i.test(c.error)) return { error: c.error };
      continue;
    }
    const a = await acceptChallenge(them, c.fightId);
    if (!a.ok) continue;
    await db.from("blitz_queue").delete().eq("user_id", me.id);
    return { fightId: c.fightId };
  }

  const { error } = await db.from("blitz_queue").insert({ user_id: me.id });
  if (error) await db.from("blitz_queue").update({ seen_at: new Date().toISOString() }).eq("user_id", me.id);
  return { waiting: true, others: await othersWaiting(me.id) };
}

/** The waiting screen checks in: still waiting, or did someone pair with me? */
export async function blitzStatus(me: Profile): Promise<BlitzState> {
  const db = createAdminClient();
  const running = await activeBlitz(me.id);
  if (running) {
    await db.from("blitz_queue").delete().eq("user_id", me.id);
    return { fightId: running };
  }
  const { data } = await db.from("blitz_queue").update({ seen_at: new Date().toISOString() }).eq("user_id", me.id).select("user_id");
  if (!data?.length) return { waiting: false };
  return { waiting: true, others: await othersWaiting(me.id) };
}

export async function leaveBlitz(me: Profile) {
  await createAdminClient().from("blitz_queue").delete().eq("user_id", me.id);
}
