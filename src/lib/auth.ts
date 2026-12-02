import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";

/** The signed-in user and their profile (if they've picked a handle). Cached per request. */
export const getViewer = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, user: null, profile: null as Profile | null };
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle<Profile>();
  return { supabase, user, profile };
});

/** For pages: must be signed in with a profile, otherwise redirect. */
export async function requireFighter() {
  const v = await getViewer();
  if (!v.user) redirect("/login");
  if (!v.profile) redirect("/onboarding");
  return { supabase: v.supabase, user: v.user, profile: v.profile };
}

/** For server actions: same check, but returns null instead of redirecting. */
export async function currentFighter() {
  const v = await getViewer();
  if (!v.user || !v.profile) return null;
  return v.profile;
}
