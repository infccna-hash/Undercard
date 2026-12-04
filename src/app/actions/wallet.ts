"use server";

import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/auth";
import { finishLink, startLink, type LinkError } from "@/lib/chain/link";
import { allow, SLOW_DOWN } from "@/lib/game/safety";

type Started = { ok: true; message: string } | { ok: false; error: string };
type Finished = { ok: true; address: string } | { ok: false; error: string };

const SAY: Record<LinkError, string> = {
  bad_address: "That isn't a wallet address.",
  bad_message: "That isn't the message we asked you to sign. Start again.",
  wrong_site: "That message was written for another site. Start again.",
  wrong_chain: "That message is for another network. Switch your wallet to Igra and start again.",
  expired: "That message has expired. Start again.",
  bad_signature: "The signature doesn't match that wallet.",
  nonce: "That link request was already used or has expired. Start again.",
  taken: "Another fighter has already linked that wallet.",
  failed: "Couldn't link the wallet. Try again.",
};

/** Step 1: the message the fighter's wallet should sign. */
export async function startWalletLink(address: string): Promise<Started> {
  const { profile } = await getViewer();
  if (!profile) return { ok: false, error: "Sign in first." };
  if (!(await allow("wallet_link", profile.id))) return { ok: false, error: SLOW_DOWN.wallet_link };
  const res = await startLink(profile.id, String(address ?? ""));
  return res.ok ? res : { ok: false, error: SAY[res.error] };
}

/** Step 2: the signed message comes back; check it and link. */
export async function finishWalletLink(message: string, signature: string): Promise<Finished> {
  const { profile } = await getViewer();
  if (!profile) return { ok: false, error: "Sign in first." };
  const res = await finishLink(profile.id, String(message ?? ""), String(signature ?? ""));
  if (!res.ok) return { ok: false, error: SAY[res.error] };
  revalidatePath("/settings");
  return res;
}
