"use server";

import { revalidatePath } from "next/cache";
import { currentFighter } from "@/lib/auth";
import { cancelContract, deliverContract, postContract, takeContract } from "@/lib/game/contracts";
import type { ActionState } from "@/lib/types";

export async function postContractAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const price = String(form.get("price") ?? "");
  const [kind, value] = price.split(":");
  if ((kind !== "intel" && kind !== "skill") || !value) return { error: "Pick what you'll pay." };
  const res = await postContract(me, {
    kind: String(form.get("kind") ?? ""),
    count: Number(form.get("count")),
    days: Number(form.get("days")),
    price: kind === "intel" ? { kind, target: value } : { kind, skill: value },
    namedHandle: String(form.get("hand") ?? ""),
  });
  revalidatePath("/contracts");
  return res.ok ? { ok: "Posted." } : { error: res.error };
}

export async function contractAction(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const id = String(form.get("contract_id") ?? "");
  const what = String(form.get("what") ?? "");
  const res =
    what === "take" ? await takeContract(me, id)
    : what === "deliver" ? await deliverContract(me, id)
    : what === "cancel" ? await cancelContract(me, id)
    : { ok: false as const, error: "Unknown action." };
  revalidatePath("/contracts");
  if (!res.ok) return { error: res.error };
  return { ok: what === "take" ? "It's yours. Get to work." : what === "deliver" ? "Done and paid." : "Called off." };
}
