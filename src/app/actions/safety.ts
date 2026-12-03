"use server";

import { revalidatePath } from "next/cache";
import { currentFighter } from "@/lib/auth";
import { block, report, unblock } from "@/lib/game/safety";
import { setRegular } from "@/lib/game/regulars";
import type { ActionState } from "@/lib/types";

export async function blockAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await block(me, String(form.get("user_id") ?? ""));
  if (!res.ok) return { error: res.error };
  revalidatePath("/fighters");
  return { ok: "Blocked. They can't challenge you or ask into your chapter, and you won't see them in searches." };
}

export async function unblockAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  await unblock(me, String(form.get("user_id") ?? ""));
  revalidatePath("/fighters");
  return { ok: "Unblocked." };
}

export async function reportAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await report(me, String(form.get("user_id") ?? ""), String(form.get("kind") ?? ""), String(form.get("detail") ?? ""));
  return res.ok ? { ok: "Thanks. It's in, and they won't know who sent it." } : { error: res.error };
}

export async function regularAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const on = form.get("on") === "1";
  const res = await setRegular(me, String(form.get("user_id") ?? ""), on);
  if (!res.ok) return { error: res.error };
  revalidatePath("/dashboard");
  revalidatePath("/fighters");
  return { ok: on ? "Added to your regulars." : "Taken off your regulars." };
}
