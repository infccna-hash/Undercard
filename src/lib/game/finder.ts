import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { notify } from "@/lib/notify/notify";
import { name } from "@/lib/format";
import type { Chapter, ChapterMember, Profile } from "@/lib/types";
import { SLOW_DOWN, allow, eitherBlocked, hiddenFrom } from "./safety";

/**
 * Finding people: searching fighters by handle or name, and asking to join
 * a chapter (the leader says yes or no; invite codes still skip the queue).
 */

export interface FighterHit {
  id: string;
  handle: string;
  display_name: string | null;
  respect: number;
  wins: number;
  losses: number;
  last_seen_at: string | null;
  avatar_style: number;
}

const clean = (q: string) => q.trim().replace(/^@/, "").replace(/[%_\\,()]/g, "").slice(0, 30);

/** Real fighters whose handle or name contains `q`. Handle starts first, then the most respected. */
export async function searchFighters(viewerId: string, q: string, limit = 8): Promise<FighterHit[]> {
  const hidden = await hiddenFrom(viewerId);
  return (await searchAll(viewerId, q, limit + hidden.size)).filter((p) => !hidden.has(p.id)).slice(0, limit);
}

async function searchAll(viewerId: string, q: string, limit: number): Promise<FighterHit[]> {
  const term = clean(q).toLowerCase();
  const db = createAdminClient();
  const cols = "id, handle, display_name, respect, wins, losses, last_seen_at, avatar_style";
  if (!term) {
    const { data } = await db.from("profiles").select(cols).eq("is_house", false).neq("id", viewerId).order("respect", { ascending: false }).limit(limit);
    return (data ?? []) as FighterHit[];
  }
  const [byHandle, byName] = await Promise.all([
    db.from("profiles").select(cols).eq("is_house", false).neq("id", viewerId).ilike("handle", `%${term}%`).limit(25),
    db.from("profiles").select(cols).eq("is_house", false).neq("id", viewerId).ilike("display_name", `%${term}%`).limit(25),
  ]);
  const seen = new Map<string, FighterHit>();
  for (const p of [...((byHandle.data ?? []) as FighterHit[]), ...((byName.data ?? []) as FighterHit[])]) seen.set(p.id, p);
  const rank = (p: FighterHit) =>
    p.handle.toLowerCase() === term ? 0 : p.handle.toLowerCase().startsWith(term) ? 1 : (p.display_name ?? "").toLowerCase().startsWith(term) ? 2 : 3;
  return [...seen.values()].sort((x, y) => rank(x) - rank(y) || y.respect - x.respect).slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* Asking to join a chapter                                            */
/* ------------------------------------------------------------------ */

export const MAX_OPEN_REQUESTS = 3;
type Result = { ok: true } | { ok: false; error: string };

async function membershipOf(userId: string) {
  const { data } = await createAdminClient().from("chapter_members").select("*").eq("user_id", userId).maybeSingle<ChapterMember>();
  return data;
}

export async function requestToJoin(me: Profile, chapterId: string, message: string): Promise<Result> {
  const db = createAdminClient();
  if (await membershipOf(me.id)) return { ok: false, error: "You're already in a chapter. Leave it first." };
  const { data: chapter } = await db.from("chapters").select("*").eq("id", chapterId).maybeSingle<Chapter>();
  if (!chapter || chapter.is_house) return { ok: false, error: "That chapter doesn't take requests." };
  if (await eitherBlocked(me.id, chapter.leader_id)) return { ok: false, error: "That chapter isn't taking requests from you." };
  if (!(await allow("chapter_request", me.id))) return { ok: false, error: SLOW_DOWN.chapter_request };
  const { count } = await db.from("chapter_requests").select("id", { count: "exact", head: true }).eq("user_id", me.id).eq("status", "pending");
  if ((count ?? 0) >= MAX_OPEN_REQUESTS) return { ok: false, error: `You can have ${MAX_OPEN_REQUESTS} requests open at a time. Withdraw one first.` };
  const { data, error } = await db
    .from("chapter_requests")
    .insert({ chapter_id: chapter.id, user_id: me.id, message: message.trim().slice(0, 140) || null })
    .select("id");
  if (error || !data?.length) return { ok: false, error: "You've already asked to join this one." };
  await notify({
    userId: chapter.leader_id,
    kind: "chapter_request",
    title: `${name(me)} wants into ${chapter.name}`,
    body: message.trim().slice(0, 140) || "Open the chapter page to let them in or turn them away.",
    link: `/chapters/${chapter.slug}`,
    dedupe: `chapter_request:${(data[0] as { id: string }).id}`,
  });
  return { ok: true };
}

export async function withdrawRequest(me: Profile, requestId: string): Promise<Result> {
  const { data } = await createAdminClient()
    .from("chapter_requests")
    .update({ status: "withdrawn", decided_at: new Date().toISOString() })
    .eq("id", requestId)
    .eq("user_id", me.id)
    .eq("status", "pending")
    .select("id");
  return data?.length ? { ok: true } : { ok: false, error: "That request isn't open any more." };
}

/** The chapter's leader lets someone in, or turns them away. */
export async function answerRequest(leader: Profile, requestId: string, accept: boolean): Promise<Result> {
  const db = createAdminClient();
  const { data: req } = await db.from("chapter_requests").select("*").eq("id", requestId).maybeSingle<{ id: string; chapter_id: string; user_id: string; status: string }>();
  if (!req || req.status !== "pending") return { ok: false, error: "That request isn't open any more." };
  const { data: chapter } = await db.from("chapters").select("*").eq("id", req.chapter_id).maybeSingle<Chapter>();
  if (!chapter || chapter.leader_id !== leader.id) return { ok: false, error: "Only the chapter leader can answer requests." };

  if (accept) {
    if (await membershipOf(req.user_id)) {
      await db.from("chapter_requests").update({ status: "withdrawn", decided_at: new Date().toISOString() }).eq("id", req.id);
      return { ok: false, error: "They've joined another chapter in the meantime." };
    }
    const { error } = await db.from("chapter_members").insert({ chapter_id: chapter.id, user_id: req.user_id });
    if (error) return { ok: false, error: "Couldn't add them. They may have just joined somewhere else." };
  }
  const { data: flipped } = await db
    .from("chapter_requests")
    .update({ status: accept ? "accepted" : "declined", decided_at: new Date().toISOString() })
    .eq("id", req.id)
    .eq("status", "pending")
    .select("id");
  if (!flipped?.length) return { ok: false, error: "That request isn't open any more." };
  if (accept) {
    // Their other open requests are moot now.
    await db.from("chapter_requests").update({ status: "withdrawn", decided_at: new Date().toISOString() }).eq("user_id", req.user_id).eq("status", "pending");
  }
  await notify({
    userId: req.user_id,
    kind: "chapter_request",
    title: accept ? `You're in ${chapter.name}` : `${chapter.name} turned you away`,
    body: accept ? "Meet the roster, and read the house rules." : "Find another crew, or start your own.",
    link: accept ? `/chapters/${chapter.slug}` : "/chapters",
    dedupe: `chapter_answer:${req.id}`,
  });
  return { ok: true };
}
