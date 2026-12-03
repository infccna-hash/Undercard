"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentFighter } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createChallenge } from "@/lib/game/fight-service";
import { touch } from "@/lib/game/presence";
import { predict } from "@/lib/game/predictions";
import { sendTaunt } from "@/lib/game/taunts";
import { react } from "@/lib/game/crowd";
import { offerGrudge, respondGrudge } from "@/lib/game/grudges";
import { declareWar, respondWar } from "@/lib/game/wars";
import { offerMentorship, respondMentorship } from "@/lib/game/mentors";
import type { ActionState } from "@/lib/types";

/** The browser pings this once a minute while a tab is open, so others can see you're around. */
export async function heartbeat(): Promise<void> {
  const me = await currentFighter();
  if (me) await touch(me.id);
}

export async function quickFight(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await createChallenge(me, String(form.get("handle") ?? ""), { quick: true });
  if (!res.ok) return { error: res.error };
  redirect(`/fights/${res.fightId}`);
}

export async function predictTurn(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const id = String(form.get("fight_id"));
  const res = await predict(me, id, String(form.get("pick")));
  if (!res.ok) return { error: res.error };
  revalidatePath(`/fights/${id}`);
  return { ok: "Called. We'll see." };
}

export async function taunt(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const id = String(form.get("fight_id"));
  const res = await sendTaunt(me, id, String(form.get("line")));
  if (!res.ok) return { error: res.error };
  revalidatePath(`/fights/${id}`);
  return { ok: "Sent." };
}

export async function offerGrudgeAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await offerGrudge(me, String(form.get("them")));
  if (!res.ok) return { error: res.error };
  revalidatePath("/", "layout");
  return { ok: "Offer sent. It's up to them now." };
}

export async function respondGrudgeAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await respondGrudge(me, String(form.get("grudge_id")), form.get("answer") === "yes");
  if (!res.ok) return { error: res.error };
  if (res.fightId) redirect(`/fights/${res.fightId}`);
  revalidatePath("/", "layout");
  return { ok: "Declined." };
}

export async function declareWarAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await declareWar(me, String(form.get("slug") ?? ""));
  if (!res.ok) return { error: res.error };
  revalidatePath("/", "layout");
  return { ok: "Declared. Their leader has to accept." };
}

export async function respondWarAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await respondWar(me, String(form.get("war_id")), form.get("answer") === "yes");
  if (!res.ok) return { error: res.error };
  revalidatePath("/", "layout");
  return { ok: form.get("answer") === "yes" ? "It's war. 48 hours." : "Declined." };
}

export async function vouchAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await offerMentorship(me, String(form.get("mentee")));
  if (!res.ok) return { error: res.error };
  revalidatePath("/", "layout");
  return { ok: "Offer sent." };
}

export async function respondMentorAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await respondMentorship(me, form.get("answer") === "yes");
  if (!res.ok) return { error: res.error };
  revalidatePath("/", "layout");
  return { ok: form.get("answer") === "yes" ? "Accepted. Now go win one." : "Declined." };
}

export async function markInboxRead(): Promise<void> {
  const me = await currentFighter();
  if (!me) return;
  await createAdminClient().from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", me.id).is("read_at", null);
  revalidatePath("/", "layout");
}

export async function savePushSubscription(sub: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<{ ok: boolean }> {
  const me = await currentFighter();
  if (!me || !sub?.endpoint?.startsWith("https://") || !sub.keys?.p256dh || !sub.keys?.auth) return { ok: false };
  const db = createAdminClient();
  await db.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
  const { error } = await db.from("push_subscriptions").insert({ endpoint: sub.endpoint, user_id: me.id, p256dh: sub.keys.p256dh, auth: sub.keys.auth });
  return { ok: !error };
}

/** A signed-out browser stops getting anyone's notifications. The endpoint itself is the secret. */
export async function releasePushSubscription(endpoint: string): Promise<void> {
  if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) return;
  await createAdminClient().from("push_subscriptions").delete().eq("endpoint", endpoint);
}

export async function removePushSubscription(endpoint: string): Promise<void> {
  const me = await currentFighter();
  if (!me) return;
  await createAdminClient().from("push_subscriptions").delete().eq("endpoint", endpoint).eq("user_id", me.id);
}

/** The crowd: one reaction from whoever's watching. */
export async function reactToFight(fightId: string, reaction: string): Promise<{ ok: boolean; error?: string }> {
  const me = await currentFighter();
  if (!me) return { ok: false, error: "Sign in first." };
  const res = await react(me, fightId, reaction);
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}
