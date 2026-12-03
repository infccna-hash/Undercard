import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";
import { campaignProgress, type Campaign } from "./campaign.ts";

/** The visible house ladder, in order. */
export async function houseLadder(): Promise<Profile[]> {
  const { data } = await createAdminClient().from("profiles").select("*").eq("is_house", true).eq("house_hidden", false).order("house_order", { ascending: true });
  return (data ?? []) as Profile[];
}

export async function loadCampaign(userId: string, house?: Profile[]): Promise<Campaign> {
  const ladder = house ?? (await houseLadder());
  const { data } = await createAdminClient()
    .from("fights")
    .select("opponent_id, tier")
    .eq("challenger_id", userId)
    .eq("mode", "house")
    .eq("status", "finished")
    .eq("winner_id", userId)
    .limit(2000);
  return campaignProgress(ladder, (data ?? []) as { opponent_id: string; tier: number }[]);
}
