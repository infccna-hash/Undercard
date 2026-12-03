"use server";

import { revalidatePath } from "next/cache";
import { currentFighter } from "@/lib/auth";
import { blitzStatus, joinBlitz, leaveBlitz, type BlitzState } from "@/lib/game/blitz";
import { blitzTimeout } from "@/lib/game/fight-service";

export async function findBlitz(): Promise<BlitzState | { error: string }> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  return joinBlitz(me);
}

export async function checkBlitz(): Promise<BlitzState> {
  const me = await currentFighter();
  if (!me) return { waiting: false };
  return blitzStatus(me);
}

export async function cancelBlitz(): Promise<void> {
  const me = await currentFighter();
  if (me) await leaveBlitz(me);
}

/** A blitz clock hit zero on someone's screen. */
export async function blitzClockOut(fightId: string): Promise<{ ok: boolean }> {
  const me = await currentFighter();
  if (!me) return { ok: false };
  const res = await blitzTimeout(me, fightId);
  revalidatePath(`/fights/${fightId}`);
  return { ok: res.ok };
}
