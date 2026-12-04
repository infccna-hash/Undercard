"use server";

import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/auth";
import { finishLink, startLink, type LinkError } from "@/lib/chain/link";
import { allow } from "@/lib/game/safety";

/** Errors come back as codes; the screen says them in the fighter's language. */
export type WalletError = LinkError | "signin" | "slow" | "linked_already";
type Started = { ok: true; message: string } | { ok: false; error: WalletError };
type Finished = { ok: true; address: string } | { ok: false; error: WalletError };

/** Step 1: the message the fighter's wallet should sign. */
export async function startWalletLink(address: string): Promise<Started> {
  const { profile } = await getViewer();
  if (!profile) return { ok: false, error: "signin" };
  if (profile.wallet_address) return { ok: false, error: "linked_already" };
  if (!(await allow("wallet_link", profile.id))) return { ok: false, error: "slow" };
  return startLink(profile.id, String(address ?? ""));
}

/** Step 2: the signed message comes back; check it and link. */
export async function finishWalletLink(message: string, signature: string): Promise<Finished> {
  const { profile } = await getViewer();
  if (!profile) return { ok: false, error: "signin" };
  if (profile.wallet_address) return { ok: false, error: "linked_already" };
  const res = await finishLink(profile.id, String(message ?? ""), String(signature ?? ""));
  if (res.ok) revalidatePath("/settings");
  return res;
}
