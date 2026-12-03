"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentFighter } from "@/lib/auth";
import { slugify } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionState, Chapter, ChapterMember } from "@/lib/types";
import { answerRequest, requestToJoin, withdrawRequest } from "@/lib/game/finder";
import { SLOW_DOWN, allow, claimLeadership, handOver } from "@/lib/game/safety";

const newCode = () => randomBytes(5).toString("hex"); // 10 hex chars

async function myMembership(userId: string) {
  const { data } = await createAdminClient()
    .from("chapter_members")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle<ChapterMember>();
  return data;
}

export async function createChapter(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  if (await myMembership(me.id)) return { error: "Leave your current chapter before starting a new one." };

  const name = String(form.get("name") ?? "").trim();
  const motto = String(form.get("motto") ?? "").trim().slice(0, 120) || null;
  if (name.length < 3 || name.length > 40) return { error: "Chapter names are 3 to 40 characters." };
  const base = slugify(name);
  if (base.length < 3) return { error: "Use at least three letters or numbers in the name." };

  const db = createAdminClient();
  let chapter: Chapter | null = null;
  for (let i = 0; i < 5 && !chapter; i++) {
    const slug = i === 0 ? base : `${base.slice(0, 34)}-${randomBytes(2).toString("hex")}`;
    const { data, error } = await db
      .from("chapters")
      .insert({ name, slug, motto, leader_id: me.id })
      .select("*")
      .single<Chapter>();
    if (data) chapter = data;
    else if (error?.code !== "23505") return { error: "Couldn't start the chapter. Try again." };
  }
  if (!chapter) return { error: "That name is too close to an existing chapter. Try another." };

  const { error: joinErr } = await db
    .from("chapter_members")
    .insert({ chapter_id: chapter.id, user_id: me.id, role: "leader" });
  if (joinErr) {
    await db.from("chapters").delete().eq("id", chapter.id);
    return { error: "You joined another chapter in the meantime." };
  }
  await db.from("chapter_invites").insert({ chapter_id: chapter.id, code: newCode() });
  await closeMyRequests(me.id);
  redirect(`/chapters/${chapter.slug}`);
}

export async function joinChapter(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  if (await myMembership(me.id)) return { error: "You're already in a chapter. Leave it first." };

  const code = String(form.get("code") ?? "").trim().toLowerCase();
  if (!(await allow("invite_code", me.id))) return { error: SLOW_DOWN.invite_code };
  const db = createAdminClient();
  const { data: invite } = await db.from("chapter_invites").select("chapter_id").eq("code", code).maybeSingle();
  if (!invite) return { error: "That invite code doesn't open any door. Ask for a fresh one." };

  const { error } = await db.from("chapter_members").insert({ chapter_id: invite.chapter_id, user_id: me.id });
  if (error) return { error: "Couldn't join. You may already be in a chapter." };
  await closeMyRequests(me.id);
  const { data: chapter } = await db.from("chapters").select("slug").eq("id", invite.chapter_id).single();
  redirect(`/chapters/${chapter!.slug}`);
}

export async function leaveChapter(): Promise<void> {
  const me = await currentFighter();
  if (!me) redirect("/login");
  const membership = await myMembership(me.id);
  if (!membership) redirect("/chapters");

  const db = createAdminClient();
  await db.from("chapter_members").delete().eq("user_id", me.id);

  if (membership.role === "leader") {
    // Hand the chapter to the longest-standing member, or close it if empty.
    const { data: next } = await db
      .from("chapter_members")
      .select("user_id")
      .eq("chapter_id", membership.chapter_id)
      .order("joined_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (next) {
      await db.from("chapter_members").update({ role: "leader" }).eq("user_id", next.user_id);
      await db.from("chapters").update({ leader_id: next.user_id }).eq("id", membership.chapter_id);
    } else {
      await db.from("chapters").delete().eq("id", membership.chapter_id);
    }
  }
  redirect("/chapters");
}

async function requireLeader() {
  const me = await currentFighter();
  if (!me) return null;
  const m = await myMembership(me.id);
  return m?.role === "leader" ? m : null;
}

export async function updateChapter(_: ActionState, form: FormData): Promise<ActionState> {
  const m = await requireLeader();
  if (!m) return { error: "Only the chapter leader can change this." };
  const motto = String(form.get("motto") ?? "").trim().slice(0, 120) || null;
  const rules = String(form.get("house_rules") ?? "")
    .split("\n")
    .map((r) => r.trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, 10);
  const { data } = await createAdminClient()
    .from("chapters")
    .update({ motto, house_rules: rules })
    .eq("id", m.chapter_id)
    .select("slug")
    .single();
  revalidatePath(`/chapters/${data?.slug}`);
  return { ok: "Saved." };
}

export async function rotateInvite(): Promise<void> {
  const m = await requireLeader();
  if (!m) return;
  const db = createAdminClient();
  await db
    .from("chapter_invites")
    .update({ code: newCode(), rotated_at: new Date().toISOString() })
    .eq("chapter_id", m.chapter_id);
  const { data } = await db.from("chapters").select("slug").eq("id", m.chapter_id).single();
  revalidatePath(`/chapters/${data?.slug}`);
}

export async function removeMember(form: FormData): Promise<void> {
  const m = await requireLeader();
  if (!m) return;
  const target = String(form.get("user_id"));
  if (target === m.user_id) return;
  const db = createAdminClient();
  await db.from("chapter_members").delete().eq("chapter_id", m.chapter_id).eq("user_id", target);
  const { data } = await db.from("chapters").select("slug").eq("id", m.chapter_id).single();
  revalidatePath(`/chapters/${data?.slug}`);
}

/** Once you're in a chapter, your other requests are moot. */
async function closeMyRequests(userId: string) {
  await createAdminClient()
    .from("chapter_requests")
    .update({ status: "withdrawn", decided_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("status", "pending");
}

export async function askToJoin(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await requestToJoin(me, String(form.get("chapter_id") ?? ""), String(form.get("message") ?? ""));
  if (!res.ok) return { error: res.error };
  revalidatePath("/chapters");
  return { ok: "Asked. The leader will see it in their inbox." };
}

export async function withdrawAsk(form: FormData): Promise<void> {
  const me = await currentFighter();
  if (!me) return;
  await withdrawRequest(me, String(form.get("request_id") ?? ""));
  revalidatePath("/chapters");
}

export async function answerAsk(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await answerRequest(me, String(form.get("request_id") ?? ""), form.get("answer") === "accept");
  if (!res.ok) return { error: res.error };
  const { data } = await createAdminClient().from("chapter_members").select("chapters(slug)").eq("user_id", me.id).maybeSingle();
  revalidatePath(`/chapters/${(data?.chapters as unknown as { slug: string } | null)?.slug ?? ""}`);
  return { ok: form.get("answer") === "accept" ? "They're in." : "Turned away." };
}

export async function handOverChapter(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await handOver(me, String(form.get("user_id") ?? ""));
  if (!res.ok) return { error: res.error };
  revalidatePath("/chapters");
  return { ok: "Handed over. You're a member now." };
}

export async function claimChapter(_: ActionState, _form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await claimLeadership(me);
  if (!res.ok) return { error: res.error };
  revalidatePath("/chapters");
  return { ok: "You lead the chapter now." };
}
