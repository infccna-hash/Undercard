"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentFighter } from "@/lib/auth";
import * as fights from "@/lib/game/fight-service";
import type { ActionState } from "@/lib/types";

export async function challenge(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  // Mind games (blind simultaneous turns) are retired for new fights; running ones still play out.
  const res = await fights.createChallenge(me, String(form.get("handle") ?? ""), { simultaneous: false });
  if (!res.ok) return { error: res.error };
  redirect(`/fights/${res.fightId}`);
}

export async function accept(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const id = String(form.get("fight_id"));
  const res = await fights.acceptChallenge(me, id);
  if (!res.ok) return { error: res.error };
  redirect(`/fights/${id}`);
}

export async function decline(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await fights.closeChallenge(me, String(form.get("fight_id")), "declined");
  revalidatePath("/dashboard");
  return res.ok ? { ok: "Declined." } : { error: res.error };
}

export async function cancel(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await fights.closeChallenge(me, String(form.get("fight_id")), "cancelled");
  revalidatePath("/dashboard");
  return res.ok ? { ok: "Challenge withdrawn." } : { error: res.error };
}

export async function lockIn(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const id = String(form.get("fight_id"));
  const beats = form.getAll("beat").map(String);
  const trap = String(form.get("trap") ?? "") || null;
  const res = await fights.submitMove(me, id, beats.length ? beats : String(form.get("move") ?? ""), trap);
  revalidatePath(`/fights/${id}`);
  return res.ok ? { ok: "Move made." } : { error: res.error };
}

export async function forfeit(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const id = String(form.get("fight_id"));
  const res = await fights.claimForfeit(me, id);
  revalidatePath(`/fights/${id}`);
  return res.ok ? { ok: "Win claimed by forfeit." } : { error: res.error };
}
