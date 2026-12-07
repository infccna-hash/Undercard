"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentFighter } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { startPracticeFight, throwInTowel } from "@/lib/game/fight-service";
import { startFightCard } from "@/lib/game/cards";
import type { ActionState } from "@/lib/types";

/** The welcome pop-up. "fight" drops a new player straight into their first fight. */
export async function dismissWelcome(form: FormData): Promise<void> {
  const me = await currentFighter();
  if (!me) redirect("/login");
  await createAdminClient().from("profiles").update({ welcomed_at: new Date().toISOString() }).eq("id", me.id);
  if (form.get("then") === "fight") {
    const res = await startPracticeFight(me, "the_wall", "house");
    if (res.ok && res.fightId) redirect(`/fights/${res.fightId}`);
  }
  revalidatePath("/", "layout");
}

export async function sparHouse(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await startPracticeFight(me, String(form.get("handle") ?? ""), "house", Number(form.get("tier") ?? 1) || 1);
  if (!res.ok) return { error: res.error };
  redirect(`/fights/${res.fightId}`);
}

export async function fightGhost(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await startPracticeFight(me, String(form.get("handle") ?? ""), "ghost");
  if (!res.ok) return { error: res.error };
  redirect(`/fights/${res.fightId}`);
}

export async function towel(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const id = String(form.get("fight_id"));
  const res = await throwInTowel(me, id);
  revalidatePath(`/fights/${id}`);
  return res.ok ? { ok: "Towel thrown." } : { error: res.error };
}

export async function markReportSeen(): Promise<void> {
  const me = await currentFighter();
  if (!me) return;
  await createAdminClient().from("profiles").update({ report_seen_at: new Date().toISOString() }).eq("id", me.id);
  revalidatePath("/dashboard");
}

export async function startCard(_: ActionState): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await startFightCard(me);
  revalidatePath("/chapters");
  return res.ok ? { ok: "The fight card is on. Bracket fights are live." } : { error: res.error };
}
