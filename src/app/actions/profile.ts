"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getViewer } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionState } from "@/lib/types";
import { revalidatePath } from "next/cache";
import { takeVow } from "@/lib/game/cult";
import { isStyle } from "@/lib/game/engine";
import { getLocale } from "@/lib/i18n/server";
import { isLocale } from "@/lib/i18n/dict";

export async function createProfile(_: ActionState, form: FormData): Promise<ActionState> {
  const { user, profile } = await getViewer();
  if (!user) redirect("/login");
  if (profile) redirect("/");

  const handle = String(form.get("handle") ?? "").trim().toLowerCase().replace(/^@/, "");
  const displayName = String(form.get("display_name") ?? "").trim().slice(0, 40) || null;
  if (!/^[a-z0-9_]{3,20}$/.test(handle)) {
    return { error: "Handles are 3 to 20 characters: lowercase letters, numbers and underscores." };
  }

  // The language they've been reading in so far (a switch they tapped, or their phone's) becomes their saved choice.
  const locale = await getLocale();
  const { error } = await createAdminClient()
    .from("profiles")
    .insert({ id: user.id, handle, display_name: displayName, locale });
  if (error?.code === "23505") return { error: `@${handle} is taken. Try another.` };
  if (error) return { error: "Couldn't save your profile. Try again." };
  redirect("/");
}

export async function updateDisplayName(_: ActionState, form: FormData): Promise<ActionState> {
  const { profile } = await getViewer();
  if (!profile) return { error: "Sign in first." };
  const displayName = String(form.get("display_name") ?? "").trim().slice(0, 40) || null;
  const { error } = await createAdminClient().from("profiles").update({ display_name: displayName }).eq("id", profile.id);
  return error ? { error: "Couldn't save." } : { ok: "Saved." };
}

/** Speak your vow. Once only; it can't be edited. */
export async function speakVow(_: ActionState, form: FormData): Promise<ActionState> {
  const { profile } = await getViewer();
  if (!profile) return { error: "Sign in first." };
  if (form.get("confirm") !== "yes") return { error: "Tick the box. A vow can't be taken back." };
  const res = await takeVow(profile, form.get("vow"));
  if (!res.ok) return { error: res.error };
  revalidatePath("/", "layout");
  return { ok: "Spoken. It's yours now." };
}

/** Settings: name, face, email notifications, language. */
export async function saveSettings(_: ActionState, form: FormData): Promise<ActionState> {
  const { profile } = await getViewer();
  if (!profile) return { error: "Sign in first." };
  const displayName = String(form.get("display_name") ?? "").trim().slice(0, 40) || null;
  const face = Math.trunc(Number(form.get("avatar_style") ?? 0));
  const locale = String(form.get("locale") ?? "en");
  if (!Number.isFinite(face) || face < 0 || face > 11) return { error: "Pick one of the faces." };
  if (!["en", "fr", "ar"].includes(locale)) return { error: "Pick a language." };
  const styleRaw = String(form.get("style") ?? "");
  if (styleRaw && !isStyle(styleRaw)) return { error: "Pick one of the fighting styles." };
  const style = styleRaw || null;
  const { error } = await createAdminClient()
    .from("profiles")
    .update({ display_name: displayName, avatar_style: face, email_opt_in: form.get("email_opt_in") === "on", locale, style })
    .eq("id", profile.id);
  if (error) return { error: "Couldn't save. Try again." };
  (await cookies()).set("uc_locale", locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}

/** The language switch: for anyone, signed in or not. Saved on the profile too, so it follows them to other devices. */
export async function setLocale(form: FormData): Promise<void> {
  const locale = String(form.get("locale") ?? "");
  if (!isLocale(locale)) return;
  (await cookies()).set("uc_locale", locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  const { profile } = await getViewer();
  if (profile) {
    const { error } = await createAdminClient().from("profiles").update({ locale }).eq("id", profile.id);
    if (error) console.error("setLocale: couldn't save the profile's language", error.message);
  }
  revalidatePath("/", "layout");
}
