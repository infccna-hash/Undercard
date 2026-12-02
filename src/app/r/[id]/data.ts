import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Fight, FightRound, Profile } from "@/lib/types";

/**
 * A shared replay is public, so it's loaded with the service role and trimmed
 * to what the page shows: finished fights only, names and handles, the beats.
 */
export const loadReplay = cache(async (id: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = createAdminClient();
  const { data: fight } = await db.from("fights").select("*").eq("id", id).maybeSingle<Fight>();
  if (!fight || fight.status !== "finished") return null;
  const [{ data: ps }, { data: rs }] = await Promise.all([
    db.from("profiles").select("id, handle, display_name, respect, is_house, legend_at").in("id", [fight.challenger_id, fight.opponent_id]),
    db.from("fight_rounds").select("*").eq("fight_id", id).order("round", { ascending: true }),
  ]);
  const a = (ps ?? []).find((p) => p.id === fight.challenger_id) as Profile | undefined;
  const b = (ps ?? []).find((p) => p.id === fight.opponent_id) as Profile | undefined;
  if (!a || !b) return null;
  return { fight, a, b, rounds: (rs ?? []) as FightRound[] };
});
