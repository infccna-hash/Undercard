import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Fight, FightRound, Profile, ScarKind } from "@/lib/types";
import { RULES } from "./engine";
import { chronicleCardChampion } from "./cult";

/**
 * Scars are permanent marks for fights that mattered. Each kind is earned once.
 * Pure rules live in scarsEarned() so they can be tested without a database.
 */

export { SCARS_INFO as SCARS } from "@/lib/scars-info";

export interface ScarContext {
  side: "a" | "b";
  won: boolean;
  reason: NonNullable<Fight["end_reason"]>;
  roundsPlayed: number; // turns played, both fighters' together
  minHpShare: number; // lowest health share this fighter reached during the fight
  startMaxHp: number;
  ownRespect: number;
  opponentRespect: number;
}

export function scarsEarned(c: ScarContext): ScarKind[] {
  const out: ScarKind[] = [];
  if (c.roundsPlayed >= RULES.maxTurns) out.push("full_distance");
  if (!c.won || c.reason === "towel") return out;
  out.push("first_blood");
  if (c.reason === "knockout") out.push("knockout_artist");
  if (c.minHpShare <= 0.25) out.push("comeback");
  if (c.opponentRespect - c.ownRespect >= 150) out.push("giant_slayer");
  if (c.startMaxHp <= RULES.baseHp - 6 * RULES.hpPerBruise) out.push("iron_jaw");
  return out;
}

export async function awardScars(fight: Fight, winner: "a" | "b" | null, pa: Profile, pb: Profile) {
  const db = createAdminClient();
  const { data } = await db
    .from("fight_rounds")
    .select("round, turn, a_hp, b_hp")
    .eq("fight_id", fight.id)
    .order("round", { ascending: true });
  const rounds = (data ?? []) as Pick<FightRound, "round" | "turn" | "a_hp" | "b_hp">[];
  const turnsPlayed = rounds.reduce((m, r) => Math.max(m, r.turn ?? 0), 0);
  const reason = fight.end_reason ?? "decision";

  for (const [p, side, other] of [[pa, "a", pb], [pb, "b", pa]] as const) {
    if (p.is_house) continue;
    // A ghost's owner wasn't there, so their ghost's fights earn them nothing.
    if (fight.mode === "ghost" && side === "b") continue;
    const maxHp = (side === "a" ? fight.a_max_hp : fight.b_max_hp) ?? RULES.baseHp;
    const minHp = rounds.reduce((m, r) => Math.min(m, side === "a" ? r.a_hp : r.b_hp), maxHp);
    const kinds = scarsEarned({
      side,
      won: winner === side,
      reason,
      roundsPlayed: turnsPlayed,
      minHpShare: maxHp ? minHp / maxHp : 1,
      startMaxHp: maxHp,
      ownRespect: p.respect,
      opponentRespect: other.respect,
    });

    if (winner === side && fight.mode === "house" && (await beatAllHouse(p.id))) kinds.push("house_cleaner");

    for (const kind of kinds) {
      // Each scar is earned once; the primary key turns repeats into no-ops.
      await db.from("scars").insert({ user_id: p.id, kind, fight_id: fight.id });
    }
  }
}

async function beatAllHouse(userId: string) {
  const db = createAdminClient();
  const [{ data: house }, { data: wins }] = await Promise.all([
    db.from("profiles").select("id").eq("is_house", true).eq("house_hidden", false),
    db.from("fights").select("opponent_id").eq("challenger_id", userId).eq("mode", "house").eq("winner_id", userId),
  ]);
  const beaten = new Set((wins ?? []).map((w) => w.opponent_id as string));
  return (house ?? []).length > 0 && (house ?? []).every((h) => beaten.has(h.id as string));
}

export async function awardCardChampion(userId: string, fightId: string | null) {
  await createAdminClient().from("scars").insert({ user_id: userId, kind: "card_champion", fight_id: fightId });
  try {
    await chronicleCardChampion(userId, fightId);
  } catch (e) {
    console.error("chronicleCardChampion failed", e);
  }
}
