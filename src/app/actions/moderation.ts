"use server";

import { revalidatePath } from "next/cache";
import { currentFighter } from "@/lib/auth";
import { closeReport } from "@/lib/game/moderation";
import type { ActionState } from "@/lib/types";

export async function closeReportAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const outcome = form.get("outcome") === "dismissed" ? "dismissed" : "reviewed";
  const res = await closeReport(me, String(form.get("report_id") ?? ""), outcome, String(form.get("note") ?? ""));
  revalidatePath("/admin");
  return res.ok ? { ok: outcome === "reviewed" ? "Marked reviewed." : "Dismissed." } : { error: res.error };
}
