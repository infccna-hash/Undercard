"use server";

import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";
import type { Key } from "@/lib/i18n/dict";
import { ensureStable, signFighter, switchFighter } from "@/lib/game/stable";
import type { ActionState } from "@/lib/types";

export async function signFighterAction(_: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  const { profile } = await getViewer();
  if (!profile) return { error: t("nav.signIn") };
  await ensureStable(profile);
  const { profile: fresh } = await getViewer();
  const styleRaw = String(form.get("style") ?? "");
  const res = await signFighter(fresh ?? profile, {
    name: String(form.get("name") ?? ""),
    face: Math.trunc(Number(form.get("face") ?? -1)),
    style: styleRaw || null,
  });
  if (!res.ok) return { error: t(`stable.err.${res.error}` as Key) };
  revalidatePath("/stable");
  return { ok: t("stable.ok.signed") };
}

export async function switchFighterAction(_: ActionState, form: FormData): Promise<ActionState> {
  const t = await getT();
  const { profile } = await getViewer();
  if (!profile) return { error: t("nav.signIn") };
  const res = await switchFighter(profile, String(form.get("fighter") ?? ""));
  if (!res.ok) return { error: t(`stable.err.${res.error}` as Key) };
  revalidatePath("/", "layout");
  return { ok: t("stable.ok.switched") };
}
