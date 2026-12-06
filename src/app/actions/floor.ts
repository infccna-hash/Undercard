"use server";

import { redirect } from "next/navigation";
import { currentFighter } from "@/lib/auth";
import { startBusinessRun } from "@/lib/game/business";
import type { ActionState } from "@/lib/types";

/** Step into the walker's corner of a forfeited fight (Unfinished Business). */
export async function finishIt(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await startBusinessRun(me, String(form.get("fight_id") ?? ""));
  if (!res.ok) return { error: res.error };
  redirect(`/fights/${res.fightId}`);
}
