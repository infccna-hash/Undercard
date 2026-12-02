"use server";

import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionState } from "@/lib/types";

export async function createProfile(_: ActionState, form: FormData): Promise<ActionState> {
  const { user, profile } = await getViewer();
  if (!user) redirect("/login");
  if (profile) redirect("/dashboard");

  const handle = String(form.get("handle") ?? "").trim().toLowerCase().replace(/^@/, "");
  const displayName = String(form.get("display_name") ?? "").trim().slice(0, 40) || null;
  if (!/^[a-z0-9_]{3,20}$/.test(handle)) {
    return { error: "Handles are 3 to 20 characters: lowercase letters, numbers and underscores." };
  }

  const { error } = await createAdminClient()
    .from("profiles")
    .insert({ id: user.id, handle, display_name: displayName });
  if (error?.code === "23505") return { error: `@${handle} is taken. Try another.` };
  if (error) return { error: "Couldn't save your profile. Try again." };
  redirect("/dashboard");
}

export async function updateDisplayName(_: ActionState, form: FormData): Promise<ActionState> {
  const { profile } = await getViewer();
  if (!profile) return { error: "Sign in first." };
  const displayName = String(form.get("display_name") ?? "").trim().slice(0, 40) || null;
  const { error } = await createAdminClient().from("profiles").update({ display_name: displayName }).eq("id", profile.id);
  return error ? { error: "Couldn't save." } : { ok: "Saved." };
}
