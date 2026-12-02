import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { name } from "@/lib/format";
import type { Profile } from "@/lib/types";
import { chronicle } from "./cult";
import { drainEvents, emit } from "./outbox";

/**
 * Seasons: one calendar month (UTC). Standings are the respect you gained in
 * real fights during the month, so everyone starts each season level without
 * anyone's all-time respect being reset. When a month ends, its top three go
 * in the Chronicle for good.
 */

export interface Season { key: string; label: string; start: Date; end: Date }

export function seasonOf(d = new Date()): Season {
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  return {
    key: start.toISOString().slice(0, 7),
    label: start.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }),
    start,
    end,
  };
}

export const previousSeason = (now = new Date()) => seasonOf(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15)));

export interface Standing { user_id: string; gained: number; fights: number; wins: number }

export async function seasonStandings(season: Season, limit = 50): Promise<Standing[]> {
  const { data } = await createAdminClient().rpc("season_standings", {
    p_start: season.start.toISOString(),
    p_end: season.end.toISOString(),
    p_limit: limit,
  });
  return ((data ?? []) as Standing[]).map((r) => ({ user_id: r.user_id, gained: Number(r.gained), fights: Number(r.fights), wins: Number(r.wins) }));
}

const PLACE = ["first", "second", "third"];

/** Write a finished season's top three. Safe to call any number of times. */
export async function closeSeason(season: Season, now = new Date()) {
  if (now < season.end) return false;
  const db = createAdminClient();
  const { count } = await db.from("season_awards").select("place", { count: "exact", head: true }).eq("season", season.key);
  if ((count ?? 0) > 0) return false;
  const top = (await seasonStandings(season, 3)).filter((s) => s.fights > 0);
  if (!top.length) return false;
  const { data: ps } = await db.from("profiles").select("*").in("id", top.map((t) => t.user_id));
  const byId = new Map(((ps ?? []) as Profile[]).map((p) => [p.id, p]));
  const { error } = await db.from("season_awards").insert(top.map((t, i) => ({ season: season.key, place: i + 1, user_id: t.user_id, gained: t.gained })));
  if (error) return false; // someone else closed it first
  for (const [i, t] of top.entries()) {
    const gained = t.gained >= 0 ? `+${t.gained}` : `${t.gained}`;
    await chronicle({
      key: `season:${season.key}:${i + 1}`,
      kind: "season",
      subject_id: t.user_id,
      line: `${name(byId.get(t.user_id))} finished ${PLACE[i]} in the ${season.label} season: ${t.wins} wins, ${gained} respect.`,
    });
    await emit("season_closed", null, { season: season.key, label: season.label, place: i + 1, user: t.user_id });
  }
  await drainEvents();
  return true;
}

export const closeDueSeasons = (now = new Date()) => closeSeason(previousSeason(now), now);
