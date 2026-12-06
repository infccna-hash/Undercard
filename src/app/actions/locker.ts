"use server";

import { revalidatePath } from "next/cache";
import { currentFighter } from "@/lib/auth";
import { hideMessage, muteMember, reportMessage, restoreMessage, sendMessage } from "@/lib/game/locker";
import type { ActionState } from "@/lib/types";

export async function sendMessageAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await sendMessage(me, String(form.get("body") ?? ""));
  revalidatePath("/locker");
  return res.ok ? { ok: "Sent." } : { error: res.error };
}

export async function messageAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const id = String(form.get("message_id") ?? "");
  const what = String(form.get("what") ?? "");
  const res =
    what === "hide" ? await hideMessage(me, id)
    : what === "report" ? await reportMessage(me, id)
    : what === "mute" ? await muteMember(me, String(form.get("user_id") ?? ""))
    : what === "restore" ? await restoreMessage(me, id)
    : { ok: false as const, error: "Unknown action." };
  revalidatePath("/locker");
  revalidatePath("/admin");
  if (!res.ok) return { error: res.error };
  return { ok: what === "report" ? "Reported. They won't know it was you." : what === "mute" ? "Muted for a day." : "Done." };
}
