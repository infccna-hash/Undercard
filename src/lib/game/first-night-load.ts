import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";
import { ghostIsReady } from "./opponents";
import { isSettableMark, isVeteran, type Deeds } from "./first-night";

const NONE: Deeds = {
  fought: true, won: true, metSomeone: true, realFights: 99, skilled: true,
  vowed: true, ghostReady: true, inChapter: true, mentored: true,
};

/**
 * What a fighter has done, for the First Night rules. Veterans (everyone who
 * was here before the First Night) skip every query: all rooms are open.
 * Cached per request, so the header and the dashboard share one load.
 */
export const loadDeeds = cache(async (me: Profile): Promise<{ deeds: Deeds; marks: string[] }> => {
  const marks = me.first_night ?? [];
  if (isVeteran(marks)) return { deeds: NONE, marks };
  const db = createAdminClient();
  const mine = `challenger_id.eq.${me.id},opponent_id.eq.${me.id}`;
  const [finished, won, met, skills, chapter, mentor] = await Promise.all([
    db.from("fights").select("id", { count: "exact", head: true }).eq("status", "finished").or(mine),
    db.from("fights").select("id", { count: "exact", head: true }).eq("status", "finished").eq("winner_id", me.id),
    // Someone's ghost that I called out (real fights are already on the record).
    db.from("fights").select("id", { count: "exact", head: true }).eq("status", "finished").eq("mode", "ghost").eq("challenger_id", me.id),
    db.from("fighter_skills").select("skill", { count: "exact", head: true }).eq("user_id", me.id),
    db.from("chapter_members").select("user_id", { count: "exact", head: true }).eq("user_id", me.id),
    db.from("mentorships").select("mentee_id", { count: "exact", head: true }).eq("mentee_id", me.id).neq("status", "declined"),
  ]);
  const realFights = me.wins + me.losses + me.draws;
  const fought = (finished.count ?? 0) > 0;
  const deeds: Deeds = {
    fought,
    won: (won.count ?? 0) > 0,
    metSomeone: (met.count ?? 0) > 0 || realFights > 0,
    realFights,
    skilled: (skills.count ?? 0) > 0,
    vowed: !!me.vow,
    // Loading the ghost reads rounds; only worth it once there's a fight to learn from.
    ghostReady: fought ? (await ghostIsReady(me.id)).ready : false,
    inChapter: (chapter.count ?? 0) > 0,
    mentored: (mentor.count ?? 0) > 0,
  };
  return { deeds, marks };
});

/** Adds marks to the fighter's First Night record. Only marks a player may set themselves are kept. */
export async function addFirstNightMarks(userId: string, marks: string[]) {
  const wanted = marks.filter(isSettableMark);
  if (!wanted.length) return false;
  const db = createAdminClient();
  const { data } = await db.from("profiles").select("first_night").eq("id", userId).maybeSingle<{ first_night: string[] | null }>();
  const have = data?.first_night ?? [];
  const next = [...new Set([...have, ...wanted])];
  if (next.length === have.length) return true;
  const { error } = await db.from("profiles").update({ first_night: next }).eq("id", userId);
  return !error;
}

