import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Fight, Profile } from "@/lib/types";
import { allow } from "./safety";

export const REACTIONS = ["fire", "wow", "clap", "laugh", "skull"] as const;
export type Reaction = (typeof REACTIONS)[number];
export const isReaction = (v: unknown): v is Reaction => typeof v === "string" && (REACTIONS as readonly string[]).includes(v);

/** How long after the bell the crowd can still react. */
export const AFTER_BELL_MINUTES = 30;

/** A reaction from anyone watching (fighters included). Rate limited; only while the fight is live or just over. */
export async function react(me: Profile, fightId: string, reaction: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isReaction(reaction)) return { ok: false, error: "Pick a reaction." };
  const db = createAdminClient();
  const { data: f } = await db.from("fights").select("status, finished_at, mode").eq("id", fightId).maybeSingle<Pick<Fight, "status" | "finished_at" | "mode">>();
  if (!f) return { ok: false, error: "Fight not found." };
  const live = f.status === "active" || (f.status === "finished" && f.finished_at && Date.now() - new Date(f.finished_at).getTime() < AFTER_BELL_MINUTES * 60_000);
  if (!live) return { ok: false, error: "The crowd has gone home." };
  if (!(await allow("reaction", me.id))) return { ok: false, error: "Easy on the crowd noise." };
  const { error } = await db.from("fight_reactions").insert({ fight_id: fightId, user_id: me.id, reaction });
  return error ? { ok: false, error: "Couldn't send that." } : { ok: true };
}

/** Totals per reaction for a fight. */
export async function crowdTotals(fightId: string): Promise<Record<Reaction, number>> {
  const { data } = await createAdminClient().from("fight_reactions").select("reaction").eq("fight_id", fightId).limit(5000);
  const out = Object.fromEntries(REACTIONS.map((r) => [r, 0])) as Record<Reaction, number>;
  for (const r of (data ?? []) as { reaction: Reaction }[]) if (r.reaction in out) out[r.reaction]++;
  return out;
}
