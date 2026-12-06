import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";
import { allow, SLOW_DOWN } from "./safety";
import { isModerator, logAction } from "./moderation";
import { HIDE_AT_REPORTS, MESSAGE_DAYS, MUTE_HOURS, messageProblem } from "./locker-rules";

type Result = { ok: true } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });

export interface Message {
  id: string;
  chapter_id: string;
  author_id: string;
  body: string;
  hidden_at: string | null;
  hidden_by: string | null;
  created_at: string;
}

async function membershipOf(userId: string) {
  const { data } = await createAdminClient().from("chapter_members").select("chapter_id, role").eq("user_id", userId).maybeSingle();
  return data as { chapter_id: string; role: "leader" | "member" } | null;
}

async function mutedUntil(chapterId: string, userId: string) {
  const { data } = await createAdminClient().from("chapter_mutes").select("until").eq("chapter_id", chapterId).eq("user_id", userId).maybeSingle();
  const until = data?.until as string | undefined;
  return until && Date.parse(until) > Date.now() ? until : null;
}

export async function sendMessage(user: Profile, raw: string): Promise<Result> {
  const m = await membershipOf(user.id);
  if (!m) return fail("Join a chapter to talk in its locker room.");
  const why = messageProblem(raw);
  if (why) return fail(why);
  if (await mutedUntil(m.chapter_id, user.id)) return fail("Your leader muted you for a while. You can read, not talk.");
  if (!(await allow("chat", user.id))) return fail(SLOW_DOWN.chat);
  if (!(await allow("chat_day", user.id))) return fail(SLOW_DOWN.chat_day);
  const { error } = await createAdminClient().from("messages").insert({ chapter_id: m.chapter_id, author_id: user.id, body: raw.trim() });
  return error ? fail("Couldn't send it. Try again.") : { ok: true };
}

async function loadMessage(id: string) {
  const { data } = await createAdminClient().from("messages").select("*").eq("id", id).maybeSingle<Message>();
  return data;
}

/** The chapter's leader or a moderator can hide a message. */
export async function hideMessage(actor: Profile, messageId: string): Promise<Result> {
  const msg = await loadMessage(messageId);
  if (!msg) return fail("That message is gone.");
  const m = await membershipOf(actor.id);
  const leader = m?.chapter_id === msg.chapter_id && m.role === "leader";
  if (!leader && !isModerator(actor)) return fail("Only the leader can do that.");
  if (msg.hidden_at) return { ok: true };
  await createAdminClient().from("messages").update({ hidden_at: new Date().toISOString(), hidden_by: actor.id }).eq("id", msg.id);
  if (isModerator(actor) && !leader) await logAction(actor, "message_hidden", "message", msg.id);
  return { ok: true };
}

export async function restoreMessage(mod: Profile, messageId: string): Promise<Result> {
  if (!isModerator(mod)) return fail("Moderators only.");
  const msg = await loadMessage(messageId);
  if (!msg) return fail("That message is gone.");
  await createAdminClient().from("messages").update({ hidden_at: null, hidden_by: null }).eq("id", msg.id);
  await createAdminClient().from("message_reports").delete().eq("message_id", msg.id);
  await logAction(mod, "message_restored", "message", msg.id);
  return { ok: true };
}

/** The leader mutes a member of their chapter for a day: they can read, not talk. */
export async function muteMember(leader: Profile, userId: string): Promise<Result> {
  const m = await membershipOf(leader.id);
  if (!m || m.role !== "leader") return fail("Only the leader can do that.");
  if (userId === leader.id) return fail("You can't mute yourself.");
  const them = await membershipOf(userId);
  if (!them || them.chapter_id !== m.chapter_id) return fail("They're not in your chapter.");
  const until = new Date(Date.now() + MUTE_HOURS * 3_600_000).toISOString();
  const db = createAdminClient();
  await db.from("chapter_mutes").delete().eq("chapter_id", m.chapter_id).eq("user_id", userId);
  const { error } = await db.from("chapter_mutes").insert({ chapter_id: m.chapter_id, user_id: userId, until, by_id: leader.id });
  return error ? fail("Couldn't mute them. Try again.") : { ok: true };
}

/**
 * Report a message in your own room. It goes to the moderators' reports
 * (without saying who sent it), and three different members hide it.
 */
export async function reportMessage(user: Profile, messageId: string): Promise<Result> {
  const msg = await loadMessage(messageId);
  if (!msg || msg.hidden_at) return fail("That message is gone.");
  if (msg.author_id === user.id) return fail("That's your own message.");
  const m = await membershipOf(user.id);
  if (m?.chapter_id !== msg.chapter_id) return fail("That message isn't in your room.");
  if (!(await allow("message_report", user.id))) return fail(SLOW_DOWN.message_report);
  const db = createAdminClient();
  const { error } = await db.from("message_reports").insert({ message_id: msg.id, reporter_id: user.id });
  if (error?.code === "23505") return fail("You've already reported it.");
  if (error) return fail("Couldn't send the report. Try again.");
  await db.from("reports").insert({ reporter_id: user.id, subject_id: msg.author_id, kind: "message", detail: `Locker room message ${msg.id}: ${msg.body}`.slice(0, 500) });
  const { count } = await db.from("message_reports").select("reporter_id", { count: "exact", head: true }).eq("message_id", msg.id);
  if ((count ?? 0) >= HIDE_AT_REPORTS) await db.from("messages").update({ hidden_at: new Date().toISOString() }).eq("id", msg.id).is("hidden_at", null);
  return { ok: true };
}

/** The room as one member sees it: the last 14 days, oldest first, without anyone either side has blocked. */
export async function roomFor(user: Profile, limit = 100) {
  const m = await membershipOf(user.id);
  if (!m) return null;
  const db = createAdminClient();
  const since = new Date(Date.now() - MESSAGE_DAYS * 86_400_000).toISOString();
  const [{ data: rows }, { data: blocks }, muted] = await Promise.all([
    db.from("messages").select("*").eq("chapter_id", m.chapter_id).is("hidden_at", null).gt("created_at", since).order("created_at", { ascending: false }).limit(limit),
    db.from("blocks").select("blocker_id, blocked_id").or(`blocker_id.eq.${user.id},blocked_id.eq.${user.id}`),
    mutedUntil(m.chapter_id, user.id),
  ]);
  const hidden = new Set((blocks ?? []).map((b) => (b.blocker_id === user.id ? b.blocked_id : b.blocker_id) as string));
  const messages = ((rows ?? []) as Message[]).filter((x) => !hidden.has(x.author_id)).reverse();
  return { chapterId: m.chapter_id, leader: m.role === "leader", messages, mutedUntil: muted };
}

/** Moderators: recently hidden messages, newest first. */
export async function hiddenMessages(mod: Profile, limit = 20) {
  if (!isModerator(mod)) return [];
  const { data } = await createAdminClient().from("messages").select("*").not("hidden_at", "is", null).order("hidden_at", { ascending: false }).limit(limit);
  return (data ?? []) as Message[];
}

/** Housekeeping: the room forgets after 14 days. */
export async function forgetOldMessages() {
  const since = new Date(Date.now() - MESSAGE_DAYS * 86_400_000).toISOString();
  const { error } = await createAdminClient().from("messages").delete().lt("created_at", since);
  return !error;
}
