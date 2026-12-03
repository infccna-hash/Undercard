import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Fight, Profile } from "@/lib/types";

/**
 * Watch and predict: anyone who isn't in a real fight can call who'll be
 * ahead on health once the next turn is played. Calls are settled
 * from the outbox when the turn resolves. Correct calls count as "reads" on
 * your profile; they don't touch respect, so there's nothing to farm.
 */

type Result = { ok: true } | { ok: false; error: string };

export async function predict(user: Profile, fightId: string, pick: string): Promise<Result> {
  if (pick !== "a" && pick !== "b") return { ok: false, error: "Pick a corner." };
  const db = createAdminClient();
  const { data: fight } = await db.from("fights").select("*").eq("id", fightId).maybeSingle<Fight>();
  if (!fight || fight.status !== "active") return { ok: false, error: "This fight isn't live." };
  if (fight.mode !== "live" && fight.mode !== "card") return { ok: false, error: "Only real fights take calls." };
  if (fight.challenger_id === user.id || fight.opponent_id === user.id) return { ok: false, error: "You can't call your own fight." };
  const { error } = await db.from("predictions").insert({ fight_id: fight.id, turn: fight.current_round, user_id: user.id, pick });
  if (error) return { ok: false, error: "You've already called this turn." };
  return { ok: true };
}

/** Who's ahead (as a share of their health) once this turn has been played. Null when level. */
export async function turnWinner(fight: Pick<Fight, "id" | "a_max_hp" | "b_max_hp">, turn: number): Promise<"a" | "b" | null> {
  const { data } = await createAdminClient().from("fight_rounds").select("round, a_hp, b_hp").eq("fight_id", fight.id).eq("turn", turn).order("round", { ascending: false }).limit(1);
  const last = data?.[0] as { a_hp: number; b_hp: number } | undefined;
  if (!last) return null;
  const pa = last.a_hp / (fight.a_max_hp || 100), pb = last.b_hp / (fight.b_max_hp || 100);
  return pa > pb ? "a" : pb > pa ? "b" : null;
}

export async function settlePredictions(fight: Fight, turn: number) {
  const db = createAdminClient();
  const side = await turnWinner(fight, turn);
  if (!side) return;
  await db.from("predictions").update({ correct: true }).eq("fight_id", fight.id).eq("turn", turn).eq("pick", side).is("correct", null);
  await db.from("predictions").update({ correct: false }).eq("fight_id", fight.id).eq("turn", turn).neq("pick", side).is("correct", null);
}

export async function readsFor(userId: string) {
  const db = createAdminClient();
  const [{ count: correct }, { count: total }] = await Promise.all([
    db.from("predictions").select("user_id", { count: "exact", head: true }).eq("user_id", userId).eq("correct", true),
    db.from("predictions").select("user_id", { count: "exact", head: true }).eq("user_id", userId).not("correct", "is", null),
  ]);
  return { correct: correct ?? 0, total: total ?? 0 };
}
