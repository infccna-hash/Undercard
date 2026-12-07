import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { notify } from "@/lib/notify/notify";
import { name } from "@/lib/format";
import type { Chapter, Profile } from "@/lib/types";

/**
 * Keeping the club safe once strangers join:
 *   rate limits for anything spammable, blocking, reports, unanswered
 *   challenges closing on their own, and chapters that outlive their leader.
 */

type Result = { ok: true } | { ok: false; error: string };

/** Limits per fighter: [window in seconds, most allowed in that window]. */
export const LIMITS = {
  challenge: [3600, 20],
  quick: [600, 8],
  invite_code: [3600, 10],
  chapter_request: [86_400, 10],
  search: [60, 60],
  report: [86_400, 10],
  block: [3600, 30],
  reaction: [60, 20],
  mark: [86_400, 5],
  mark_answer: [86_400, 30],
  chat: [60, 20],
  chat_day: [86_400, 300],
  message_report: [86_400, 20],
  post: [3600, 6],
  post_day: [86_400, 20],
  comment: [60, 8],
  comment_day: [86_400, 200],
  wall_report: [86_400, 20],
} as const satisfies Record<string, readonly [number, number]>;
export type LimitKey = keyof typeof LIMITS;

/**
 * Counts one attempt. False means slow down.
 *
 * If the counter itself fails, the attempt is REFUSED, not allowed. A limiter
 * that opens when it breaks is not a limiter: it is a limiter that quietly
 * stops existing the day a function goes missing from a deploy, and nobody
 * notices because nothing throws. Failing closed makes that outage loud —
 * actions get refused and the error is in the logs — which is the trade this
 * club wants.
 */
export async function allow(what: LimitKey, userId: string): Promise<boolean> {
  const [windowS, max] = LIMITS[what];
  const { data, error } = await createAdminClient().rpc("hit_limit", { p_key: `${what}:${userId}`, p_window_seconds: windowS, p_max: max });
  if (error) {
    console.error(`rate limit "${what}" could not be counted, refusing the attempt`, error);
    return false;
  }
  const v = Array.isArray(data) ? (data[0] as { hit_limit?: boolean } | undefined)?.hit_limit : data;
  // No answer at all is not a yes.
  return v === true;
}

export const SLOW_DOWN: Record<LimitKey, string> = {
  chat: "Easy. Give the room a minute.",
  chat_day: "That's a lot of talking for one day. The room will be here tomorrow.",
  message_report: "You've reported a lot today. A moderator will look at what's in.",
  mark: "Five marks a day. The wall can wait until tomorrow.",
  mark_answer: "That's plenty of answers for today. Come back tomorrow.",
  challenge: "That's a lot of challenges. Give it an hour.",
  quick: "Easy. Wait a few minutes before sending more blitz fights.",
  invite_code: "Too many wrong codes. Try again in an hour.",
  chapter_request: "You've asked enough chapters today. Try again tomorrow.",
  search: "Slow down a moment.",
  report: "You've sent a lot of reports today. We'll look at those first.",
  block: "Slow down a moment.",
  reaction: "Easy on the crowd noise.",
  post: "Six posts an hour. Let the wall breathe.",
  post_day: "That's twenty posts today. The wall will be here tomorrow.",
  comment: "Easy. Give it a minute.",
  comment_day: "That's a lot of comments for one day. Come back tomorrow.",
  wall_report: "You've reported a lot today. A moderator will look at what's in.",
};

/* ------------------------------------------------------------------ */
/* Blocking                                                            */
/* ------------------------------------------------------------------ */

/** True if either fighter has blocked the other. */
export async function eitherBlocked(a: string, b: string): Promise<boolean> {
  const { data } = await createAdminClient()
    .from("blocks")
    .select("blocker_id")
    .in("blocker_id", [a, b])
    .in("blocked_id", [a, b]);
  return (data ?? []).length > 0;
}

/** Everyone `userId` shouldn't see in lists: people they blocked and people who blocked them. */
export async function hiddenFrom(userId: string): Promise<Set<string>> {
  const db = createAdminClient();
  const [mine, theirs] = await Promise.all([
    db.from("blocks").select("blocked_id").eq("blocker_id", userId),
    db.from("blocks").select("blocker_id").eq("blocked_id", userId),
  ]);
  return new Set([
    ...((mine.data ?? []) as { blocked_id: string }[]).map((r) => r.blocked_id),
    ...((theirs.data ?? []) as { blocker_id: string }[]).map((r) => r.blocker_id),
  ]);
}

export async function block(me: Profile, otherId: string): Promise<Result> {
  if (otherId === me.id) return { ok: false, error: "You can't block yourself." };
  if (!(await allow("block", me.id))) return { ok: false, error: SLOW_DOWN.block };
  const db = createAdminClient();
  const { data: other } = await db.from("profiles").select("id, is_house").eq("id", otherId).maybeSingle<Pick<Profile, "id" | "is_house">>();
  if (!other || other.is_house) return { ok: false, error: "You can't block that fighter." };
  await db.from("blocks").insert({ blocker_id: me.id, blocked_id: other.id }); // a repeat is a no-op
  // Open challenges between you are called off.
  for (const [x, y] of [[me.id, other.id], [other.id, me.id]]) {
    await db.from("fights").update({ status: "cancelled", finished_at: new Date().toISOString() }).eq("status", "pending").eq("challenger_id", x).eq("opponent_id", y);
  }
  await db.from("regulars").delete().eq("user_id", me.id).eq("fighter_id", other.id);
  return { ok: true };
}

export async function unblock(me: Profile, otherId: string): Promise<Result> {
  await createAdminClient().from("blocks").delete().eq("blocker_id", me.id).eq("blocked_id", otherId);
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

export const REPORT_KINDS = {
  vow: "Their vow",
  name: "Their name or handle",
  chapter: "Their chapter's name, motto or rules",
  message: "A message they sent me",
  post: "A post or comment on the wall",
  cheating: "Cheating or farming respect",
  other: "Something else",
} as const;
export type ReportKind = keyof typeof REPORT_KINDS;

export async function report(me: Profile, subjectId: string, kind: string, detail: string): Promise<Result> {
  if (!(kind in REPORT_KINDS)) return { ok: false, error: "Pick what the report is about." };
  if (subjectId === me.id) return { ok: false, error: "You can't report yourself." };
  if (!(await allow("report", me.id))) return { ok: false, error: SLOW_DOWN.report };
  const { error } = await createAdminClient()
    .from("reports")
    .insert({ reporter_id: me.id, subject_id: subjectId, kind, detail: detail.trim().slice(0, 500) || null });
  return error ? { ok: false, error: "Couldn't send the report. Try again." } : { ok: true };
}

/* ------------------------------------------------------------------ */
/* Farming: the same two fighters only move respect three times a day  */
/* ------------------------------------------------------------------ */

export const RATED_MEETINGS_PER_DAY = 3;

/** Whether a live fight between these two, starting now, should move respect. */
export async function liveFightIsRated(a: string, b: string): Promise<boolean> {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const db = createAdminClient();
  const [one, two] = await Promise.all([
    db.from("fights").select("id", { count: "exact", head: true }).eq("mode", "live").eq("rated", true).eq("challenger_id", a).eq("opponent_id", b).gte("accepted_at", since),
    db.from("fights").select("id", { count: "exact", head: true }).eq("mode", "live").eq("rated", true).eq("challenger_id", b).eq("opponent_id", a).gte("accepted_at", since),
  ]);
  return (one.count ?? 0) + (two.count ?? 0) < RATED_MEETINGS_PER_DAY;
}

/* ------------------------------------------------------------------ */
/* Challenges nobody answers                                           */
/* ------------------------------------------------------------------ */

export const CHALLENGE_EXPIRY_HOURS = 72;
export const QUICK_EXPIRY_MINUTES = 10;

/** Closes challenges nobody accepted in time and tells the challenger. Idempotent. */
export async function expireChallenges(): Promise<number> {
  const db = createAdminClient();
  const now = Date.now();
  const cutoffs = [
    { quick: false, before: new Date(now - CHALLENGE_EXPIRY_HOURS * 3_600_000).toISOString() },
    { quick: true, before: new Date(now - QUICK_EXPIRY_MINUTES * 60_000).toISOString() },
  ];
  let closed = 0;
  for (const c of cutoffs) {
    const { data } = await db
      .from("fights")
      .update({ status: "cancelled", end_reason: "expired", finished_at: new Date().toISOString() })
      .eq("status", "pending")
      .eq("quick", c.quick)
      .lte("created_at", c.before)
      .select("id, challenger_id, opponent_id");
    for (const f of (data ?? []) as { id: string; challenger_id: string; opponent_id: string }[]) {
      closed++;
      if (c.quick) continue; // a cold quick fight isn't news
      const { data: opp } = await db.from("profiles").select("handle, display_name").eq("id", f.opponent_id).maybeSingle();
      await notify({
        userId: f.challenger_id,
        kind: "challenge_expired",
        title: `${name(opp as Profile | null)} never answered`,
        body: `Your challenge closed after ${CHALLENGE_EXPIRY_HOURS / 24} days. Call them out again, or find someone keener.`,
        link: "/fighters",
        dedupe: `expired:${f.id}`,
      });
    }
  }
  return closed;
}

/* ------------------------------------------------------------------ */
/* Chapters outlive their leader                                       */
/* ------------------------------------------------------------------ */

export const LEADER_AWAY_DAYS = 14;

export async function handOver(leader: Profile, memberId: string): Promise<Result> {
  const db = createAdminClient();
  const { data: chapter } = await db.from("chapters").select("*").eq("leader_id", leader.id).maybeSingle<Chapter>();
  if (!chapter) return { ok: false, error: "You don't lead a chapter." };
  const { data: m } = await db.from("chapter_members").select("user_id").eq("chapter_id", chapter.id).eq("user_id", memberId).maybeSingle();
  if (!m || memberId === leader.id) return { ok: false, error: "Pick someone in your chapter." };
  await transfer(chapter, leader.id, memberId, `${name(leader)} handed you ${chapter.name}`);
  return { ok: true };
}

/** If the leader hasn't been seen for two weeks, the longest-standing member who's still around can take over. */
export async function claimLeadership(me: Profile): Promise<Result> {
  const db = createAdminClient();
  const { data: mine } = await db.from("chapter_members").select("chapter_id, role, joined_at").eq("user_id", me.id).maybeSingle<{ chapter_id: string; role: string; joined_at: string }>();
  if (!mine || mine.role === "leader") return { ok: false, error: "There's nothing to claim." };
  const { data: chapter } = await db.from("chapters").select("*").eq("id", mine.chapter_id).maybeSingle<Chapter>();
  if (!chapter) return { ok: false, error: "There's nothing to claim." };
  const { data: leader } = await db.from("profiles").select("id, last_seen_at, created_at").eq("id", chapter.leader_id).maybeSingle<Pick<Profile, "id" | "last_seen_at" | "created_at">>();
  if (!leaderIsAway(leader)) return { ok: false, error: `Your leader has been around in the last ${LEADER_AWAY_DAYS} days.` };
  const next = await successorOf(chapter.id, chapter.leader_id);
  if (next !== me.id) return { ok: false, error: "The longest-standing active member gets first claim." };
  await transfer(chapter, chapter.leader_id, me.id, `${chapter.name}'s leader went quiet, so you lead it now`);
  return { ok: true };
}

export function leaderIsAway(leader: Pick<Profile, "last_seen_at" | "created_at"> | null, now = Date.now()) {
  if (!leader) return true;
  const seen = new Date(leader.last_seen_at ?? leader.created_at).getTime();
  return now - seen > LEADER_AWAY_DAYS * 86_400_000;
}

/** The member who'd take over: longest in the chapter among those seen in the last two weeks. */
export async function successorOf(chapterId: string, leaderId: string): Promise<string | null> {
  const db = createAdminClient();
  const { data } = await db.from("chapter_members").select("user_id, joined_at").eq("chapter_id", chapterId).neq("user_id", leaderId).order("joined_at", { ascending: true });
  const ids = ((data ?? []) as { user_id: string }[]).map((r) => r.user_id);
  if (!ids.length) return null;
  const { data: ps } = await db.from("profiles").select("id, last_seen_at, created_at").in("id", ids);
  const active = new Set(((ps ?? []) as Pick<Profile, "id" | "last_seen_at" | "created_at">[]).filter((p) => !leaderIsAway(p)).map((p) => p.id));
  return ids.find((id) => active.has(id)) ?? null;
}

async function transfer(chapter: Chapter, fromId: string, toId: string, title: string) {
  const db = createAdminClient();
  await db.from("chapter_members").update({ role: "member" }).eq("chapter_id", chapter.id).eq("user_id", fromId);
  await db.from("chapter_members").update({ role: "leader" }).eq("chapter_id", chapter.id).eq("user_id", toId);
  await db.from("chapters").update({ leader_id: toId }).eq("id", chapter.id);
  await notify({ userId: toId, kind: "chapter_leader", title, body: "You let people in, set the house rules and run the fight cards now.", link: `/chapters/${chapter.slug}`, dedupe: `leader:${chapter.id}:${toId}:${Date.now()}` });
}
