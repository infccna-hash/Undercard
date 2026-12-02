import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Fight, Profile } from "@/lib/types";
import { emit, drainEvents } from "./outbox";

/**
 * The winner of a real fight may leave the loser one line. Picked from a fixed
 * list so it stays sharp and never turns nasty.
 */
export const TAUNTS = {
  same_time: "Same time next week?",
  saw_it: "I saw that coming from the first beat.",
  tell: "You've got a tell. I'm not telling you what it is.",
  rematch: "Rematch whenever you're ready. I'll be here.",
  respect: "Good fight. Genuinely.",
  study: "Study the replay. I did.",
  close: "Closer than it looked.",
  basement: "The Basement remembers.",
} as const;
export type TauntKey = keyof typeof TAUNTS;

type Result = { ok: true } | { ok: false; error: string };

export async function sendTaunt(user: Profile, fightId: string, key: string): Promise<Result> {
  if (!(key in TAUNTS)) return { ok: false, error: "Pick a line." };
  const db = createAdminClient();
  const { data: fight } = await db.from("fights").select("*").eq("id", fightId).maybeSingle<Fight>();
  if (!fight || fight.status !== "finished" || fight.winner_id !== user.id) return { ok: false, error: "Only the winner gets the last word." };
  if (fight.mode !== "live" && fight.mode !== "card") return { ok: false, error: "Save it for a real fight." };
  const to = fight.challenger_id === user.id ? fight.opponent_id : fight.challenger_id;
  const line = TAUNTS[key as TauntKey];
  const { error } = await db.from("fight_taunts").insert({ fight_id: fight.id, from_id: user.id, to_id: to, line });
  if (error) return { ok: false, error: "You've already had your say." };
  await emit("taunt_sent", fight.id, { from: user.id, to, line });
  await drainEvents();
  return { ok: true };
}
