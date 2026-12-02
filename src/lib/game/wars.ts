import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Chapter, ChapterWar, Fight, Profile } from "@/lib/types";
import { chronicle } from "./cult";
import { drainEvents, emit } from "./outbox";

/**
 * Chapter wars. A leader declares on another chapter; when that chapter's
 * leader accepts, it runs for 48 hours. Every real fight between members of
 * the two chapters that ends with a winner scores a point for the winner's
 * chapter. Points are rows keyed by fight, so nothing scores twice.
 */

export const WAR_HOURS = 48;
type Result = { ok: true } | { ok: false; error: string };

async function chapterOf(userId: string) {
  const { data } = await createAdminClient().from("chapter_members").select("chapter_id, role").eq("user_id", userId).maybeSingle();
  return data as { chapter_id: string; role: "leader" | "member" } | null;
}

export async function declareWar(leader: Profile, targetSlug: string): Promise<Result> {
  const db = createAdminClient();
  const mine = await chapterOf(leader.id);
  if (!mine || mine.role !== "leader") return { ok: false, error: "Only a chapter leader can declare war." };
  const { data: target } = await db.from("chapters").select("*").eq("slug", targetSlug.trim().toLowerCase()).maybeSingle<Chapter>();
  if (!target || target.is_house) return { ok: false, error: "No chapter by that name will take the call." };
  if (target.id === mine.chapter_id) return { ok: false, error: "That's your own chapter." };
  const { data, error } = await db.from("chapter_wars").insert({ chapter_a: mine.chapter_id, chapter_b: target.id, declared_by: leader.id }).select("id");
  if (error || !data?.length) return { ok: false, error: "One of you is already at war, or has a declaration waiting." };
  await emit("war_declared", null, { war_id: (data[0] as { id: string }).id, from: mine.chapter_id, target: target.id });
  await drainEvents();
  return { ok: true };
}

export async function respondWar(leader: Profile, warId: string, accept: boolean): Promise<Result> {
  const db = createAdminClient();
  const mine = await chapterOf(leader.id);
  const { data: war } = await db.from("chapter_wars").select("*").eq("id", warId).maybeSingle<ChapterWar>();
  if (!war || !mine || mine.role !== "leader" || war.chapter_b !== mine.chapter_id || war.status !== "declared") {
    return { ok: false, error: "That declaration isn't yours to answer." };
  }
  const now = new Date();
  const patch = accept
    ? { status: "running", starts_at: now.toISOString(), ends_at: new Date(now.getTime() + WAR_HOURS * 3_600_000).toISOString() }
    : { status: "declined" };
  const { data } = await db.from("chapter_wars").update(patch).eq("id", war.id).eq("status", "declared").select("id");
  if (!data?.length) return { ok: false, error: "That declaration isn't open any more." };
  if (accept) {
    await emit("war_started", null, { war_id: war.id, chapter_a: war.chapter_a, chapter_b: war.chapter_b });
    await drainEvents();
  }
  return { ok: true };
}

/** Score a finished real fight, if its two fighters' chapters are at war. */
export async function scoreWarFight(fight: Fight) {
  if ((fight.mode !== "live" && fight.mode !== "card") || !fight.winner_id) return;
  const db = createAdminClient();
  const { data: ms } = await db.from("chapter_members").select("user_id, chapter_id").in("user_id", [fight.challenger_id, fight.opponent_id]);
  const ca = (ms ?? []).find((m) => m.user_id === fight.challenger_id)?.chapter_id as string | undefined;
  const cb = (ms ?? []).find((m) => m.user_id === fight.opponent_id)?.chapter_id as string | undefined;
  if (!ca || !cb || ca === cb) return;
  const { data: wars } = await db.from("chapter_wars").select("*").eq("status", "running").in("chapter_a", [ca, cb]).in("chapter_b", [ca, cb]);
  const finishedAt = new Date(fight.finished_at ?? Date.now()).getTime();
  const war = ((wars ?? []) as ChapterWar[]).find(
    (w) => w.starts_at && w.ends_at && finishedAt >= new Date(w.starts_at).getTime() && finishedAt <= new Date(w.ends_at).getTime()
      // the fight has to have started during the war, too
      && new Date(fight.accepted_at ?? fight.created_at).getTime() >= new Date(w.starts_at).getTime(),
  );
  if (!war) return;
  const winnerChapter = fight.winner_id === fight.challenger_id ? ca : cb;
  await db.from("war_points").insert({ war_id: war.id, fight_id: fight.id, chapter_id: winnerChapter });
  await recount(war);
}

async function recount(war: ChapterWar) {
  const db = createAdminClient();
  const { data: pts } = await db.from("war_points").select("chapter_id").eq("war_id", war.id);
  const score_a = (pts ?? []).filter((p) => p.chapter_id === war.chapter_a).length;
  const score_b = (pts ?? []).filter((p) => p.chapter_id === war.chapter_b).length;
  await db.from("chapter_wars").update({ score_a, score_b }).eq("id", war.id);
  return { score_a, score_b };
}

/** Close every war whose 48 hours are up. Called from the cron route and when a chapter page loads. */
export async function closeFinishedWars(now = new Date()) {
  const db = createAdminClient();
  const { data: due } = await db.from("chapter_wars").select("*").eq("status", "running").lt("ends_at", now.toISOString());
  for (const war of (due ?? []) as ChapterWar[]) {
    const { score_a, score_b } = await recount(war);
    const winner = score_a > score_b ? war.chapter_a : score_b > score_a ? war.chapter_b : null;
    const { data: flipped } = await db
      .from("chapter_wars")
      .update({ status: "finished", score_a, score_b, winner_chapter: winner })
      .eq("id", war.id)
      .eq("status", "running")
      .select("id");
    if (!flipped?.length) continue;

    const { data: chs } = await db.from("chapters").select("id, name, leader_id").in("id", [war.chapter_a, war.chapter_b]);
    const nameOf = (id: string) => (chs ?? []).find((c) => c.id === id)?.name ?? "A chapter";
    const score = winner === war.chapter_b ? `${score_b}–${score_a}` : `${score_a}–${score_b}`;
    const line = winner
      ? `${nameOf(winner)} won the war against ${nameOf(winner === war.chapter_a ? war.chapter_b : war.chapter_a)}, ${score}.`
      : `${nameOf(war.chapter_a)} and ${nameOf(war.chapter_b)} fought for 48 hours and finished level, ${score}.`;

    // The war hero: whoever scored the most points for the winning side.
    let hero: string | null = null;
    if (winner) {
      const { data: pts } = await db.from("war_points").select("fight_id").eq("war_id", war.id).eq("chapter_id", winner);
      const ids = (pts ?? []).map((p) => p.fight_id as string);
      if (ids.length) {
        const { data: fs } = await db.from("fights").select("winner_id").in("id", ids);
        const tally = new Map<string, number>();
        for (const f of fs ?? []) tally.set(f.winner_id as string, (tally.get(f.winner_id as string) ?? 0) + 1);
        hero = [...tally.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
        if (hero) await db.from("scars").insert({ user_id: hero, kind: "war_hero", fight_id: null });
      }
    }
    const leader = (chs ?? []).find((c) => c.id === (winner ?? war.chapter_a))?.leader_id as string;
    await chronicle({ key: `war:${war.id}`, kind: "war", subject_id: hero ?? leader, chapter_id: winner, line });
    await emit("war_finished", null, { war_id: war.id, chapter_a: war.chapter_a, chapter_b: war.chapter_b, winner_chapter: winner, score });
  }
  if ((due ?? []).length) await drainEvents();
}

export async function warsFor(chapterId: string) {
  const db = createAdminClient();
  const [{ data: asA }, { data: asB }] = await Promise.all([
    db.from("chapter_wars").select("*").eq("chapter_a", chapterId).order("created_at", { ascending: false }).limit(10),
    db.from("chapter_wars").select("*").eq("chapter_b", chapterId).order("created_at", { ascending: false }).limit(10),
  ]);
  return [...((asA ?? []) as ChapterWar[]), ...((asB ?? []) as ChapterWar[])].sort((x, y) => y.created_at.localeCompare(x.created_at));
}
