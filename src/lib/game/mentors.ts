import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { name } from "@/lib/format";
import type { Fight, Mentorship, Profile } from "@/lib/types";
import { chronicle } from "./cult";
import { drainEvents, emit } from "./outbox";

/**
 * Mentors. A fighter with ten real wins can vouch for a newcomer who hasn't
 * had a real fight yet. When the newcomer wins their first real fight against
 * anyone but their mentor, both earn a scar and it goes in the Chronicle.
 */

export const MENTOR_MIN_WINS = 10;
export const MENTOR_MAX_ACTIVE = 3;
type Result = { ok: true } | { ok: false; error: string };

export const canMentor = (p: Pick<Profile, "wins" | "is_house">) => !p.is_house && p.wins >= MENTOR_MIN_WINS;
export const isUnblooded = (p: Pick<Profile, "wins" | "losses" | "draws" | "is_house">) => !p.is_house && p.wins + p.losses + p.draws === 0;

export async function offerMentorship(mentor: Profile, menteeId: string): Promise<Result> {
  if (!canMentor(mentor)) return { ok: false, error: `You need ${MENTOR_MIN_WINS} real wins to vouch for anyone.` };
  const db = createAdminClient();
  const { data: mentee } = await db.from("profiles").select("*").eq("id", menteeId).maybeSingle<Profile>();
  if (!mentee || mentee.id === mentor.id || !isUnblooded(mentee)) return { ok: false, error: "You can only vouch for someone who hasn't had a real fight yet." };
  const { count } = await db.from("mentorships").select("mentee_id", { count: "exact", head: true }).eq("mentor_id", mentor.id).in("status", ["offered", "active"]);
  if ((count ?? 0) >= MENTOR_MAX_ACTIVE) return { ok: false, error: `You can vouch for ${MENTOR_MAX_ACTIVE} newcomers at a time.` };
  const { data: existing } = await db.from("mentorships").select("*").eq("mentee_id", mentee.id).maybeSingle<Mentorship>();
  if (existing && existing.status !== "declined") return { ok: false, error: "Someone's already vouching for them." };
  if (existing) await db.from("mentorships").delete().eq("mentee_id", mentee.id).eq("status", "declined");
  const { error } = await db.from("mentorships").insert({ mentee_id: mentee.id, mentor_id: mentor.id });
  if (error) return { ok: false, error: "Someone's already vouching for them." };
  await emit("mentor_offered", null, { mentor: mentor.id, mentee: mentee.id });
  await drainEvents();
  return { ok: true };
}

export async function respondMentorship(mentee: Profile, accept: boolean): Promise<Result> {
  const db = createAdminClient();
  const { data } = await db
    .from("mentorships")
    .update(accept ? { status: "active" } : { status: "declined" })
    .eq("mentee_id", mentee.id)
    .eq("status", "offered")
    .select("mentee_id");
  return data?.length ? { ok: true } : { ok: false, error: "There's no offer waiting." };
}

/** After a real fight: did a mentee just win their first one? */
export async function checkMentee(fight: Fight) {
  if ((fight.mode !== "live" && fight.mode !== "card") || !fight.winner_id) return;
  const db = createAdminClient();
  const { data: m } = await db.from("mentorships").select("*").eq("mentee_id", fight.winner_id).eq("status", "active").maybeSingle<Mentorship>();
  if (!m) return;
  const loser = fight.winner_id === fight.challenger_id ? fight.opponent_id : fight.challenger_id;
  if (loser === m.mentor_id) return; // beating your own mentor doesn't count
  const { data: flipped } = await db
    .from("mentorships")
    .update({ status: "completed", fight_id: fight.id, completed_at: new Date().toISOString() })
    .eq("mentee_id", m.mentee_id)
    .eq("status", "active")
    .select("mentee_id");
  if (!flipped?.length) return;
  await db.from("scars").insert({ user_id: m.mentor_id, kind: "sponsor", fight_id: fight.id });
  await db.from("scars").insert({ user_id: m.mentee_id, kind: "vouched_for", fight_id: fight.id });
  const { data: ps } = await db.from("profiles").select("id, handle, display_name").in("id", [m.mentor_id, m.mentee_id]);
  const mentor = (ps ?? []).find((p) => p.id === m.mentor_id), mentee = (ps ?? []).find((p) => p.id === m.mentee_id);
  await chronicle({ key: `mentor:${m.mentee_id}`, kind: "mentor", subject_id: m.mentee_id, other_id: m.mentor_id, fight_id: fight.id, line: `${name(mentor)} vouched for ${name(mentee)}, and ${name(mentee)} won their first real fight.` });
  await emit("mentorship_completed", fight.id, { mentor: m.mentor_id, mentee: m.mentee_id });
}
