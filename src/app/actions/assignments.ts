"use server";

import { revalidatePath } from "next/cache";
import { currentFighter } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentWeekStart } from "@/lib/week";
import type { ActionState, Assignment } from "@/lib/types";

export async function completeAssignment(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const db = createAdminClient();
  const { data: a } = await db
    .from("assignments")
    .select("*")
    .eq("id", String(form.get("assignment_id")))
    .maybeSingle<Assignment>();
  if (!a) return { error: "Assignment not found." };
  if (a.week_start !== currentWeekStart()) return { error: "Only this week's assignment can be checked off." };

  const note = String(form.get("note") ?? "").trim().slice(0, 280) || null;
  const { error } = await db.from("assignment_completions").insert({ assignment_id: a.id, user_id: me.id, note });
  if (error?.code === "23505") return { error: "You've already checked this one off." };
  if (error) return { error: "Couldn't save. Try again." };

  await db.rpc("add_respect", { p_user_id: me.id, p_amount: a.respect_reward });
  revalidatePath("/assignments");
  revalidatePath("/dashboard");
  return { ok: `Done. +${a.respect_reward} respect.` };
}
