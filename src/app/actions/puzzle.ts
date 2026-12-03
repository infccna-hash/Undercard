"use server";

import { revalidatePath } from "next/cache";
import { currentFighter } from "@/lib/auth";
import { playPuzzle } from "@/lib/game/daily-puzzle";
import type { ActionState } from "@/lib/types";

export async function puzzleMove(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await playPuzzle(me, form.getAll("beat").map(String));
  revalidatePath("/puzzle");
  revalidatePath("/dashboard");
  if (!res.ok) return { error: res.error };
  return { ok: res.stage === "solved" ? "Solved." : "Your move." };
}
