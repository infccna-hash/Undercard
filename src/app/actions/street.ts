"use server";

import { revalidatePath } from "next/cache";
import { currentFighter } from "@/lib/auth";
import { equipSkills } from "@/lib/game/skills";
import { cancelOffer, makeOffer, respondToOffer, type Side } from "@/lib/game/offers";
import { postRumour } from "@/lib/game/rumours";
import type { ActionState } from "@/lib/types";

/** "intel:<fighter id>" or "skill:<skill>" → a side of a deal. */
function parseSide(raw: FormDataEntryValue | null): Side | null {
  const v = typeof raw === "string" ? raw : "";
  const [kind, ref] = [v.slice(0, v.indexOf(":")), v.slice(v.indexOf(":") + 1)];
  if (kind === "intel" && ref) return { kind: "intel", target: ref };
  if (kind === "skill" && ref) return { kind: "skill", skill: ref };
  return null;
}

export async function equip(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await equipSkills(me, form.getAll("skill").map(String));
  revalidatePath("/loadout");
  return res.ok ? { ok: "Loadout saved. It applies from your next fight." } : { error: res.error };
}

export async function offer(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const give = parseSide(form.get("give"));
  if (!give) return { error: "Pick what you're giving." };
  const want = parseSide(form.get("want"));
  const res = await makeOffer(me, String(form.get("to") ?? ""), give, want, String(form.get("note") ?? ""));
  revalidatePath("/intel");
  revalidatePath("/loadout");
  if (!res.ok) return { error: res.error };
  return { ok: res.settled ? "Done. It's theirs now." : "Offer sent. It goes through if they accept." };
}

export async function respond(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await respondToOffer(me, String(form.get("offer_id")), form.get("answer") === "accept");
  revalidatePath("/intel");
  return res.ok ? { ok: form.get("answer") === "accept" ? "Deal done." : "Declined." } : { error: res.error };
}

export async function withdraw(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await cancelOffer(me, String(form.get("offer_id")));
  revalidatePath("/intel");
  return res.ok ? { ok: "Withdrawn." } : { error: res.error };
}

export async function spread(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await postRumour(me, {
    subjectHandle: String(form.get("subject") ?? ""),
    claim: String(form.get("claim") ?? ""),
    move: String(form.get("move") ?? ""),
    afterMove: String(form.get("after_move") ?? ""),
    audience: form.get("audience") === "chapter" ? "chapter" : String(form.get("whisper_to") ?? ""),
  });
  revalidatePath("/intel");
  return res.ok ? { ok: "It's out there. It gets checked against the facts in 72 hours." } : { error: res.error };
}
