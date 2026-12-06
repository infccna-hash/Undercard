"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentFighter } from "@/lib/auth";
import { answerMark, postMark } from "@/lib/game/stairwell";
import { GRADE_LABEL } from "@/lib/game/stairwell-rules";
import type { ActionState } from "@/lib/types";

export async function leaveMark(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await postMark(me, String(form.get("fight_id") ?? ""), Number(form.get("turn")), String(form.get("caption") ?? ""));
  if (!res.ok) return { error: res.error };
  revalidatePath("/stairwell");
  redirect(`/stairwell/${res.id}`);
}

/** The turn planner posts fight_id = "mark-<id>" and the beats. */
export async function answerMarkMove(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const id = String(form.get("fight_id") ?? "").replace(/^mark-/, "");
  const res = await answerMark(me, id, form.getAll("beat").map(String));
  if (!res.ok) return { error: res.error };
  revalidatePath(`/stairwell/${id}`);
  revalidatePath("/stairwell");
  return { ok: GRADE_LABEL[res.grade] };
}
