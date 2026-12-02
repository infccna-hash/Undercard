import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentWeekStart } from "@/lib/week";
import { name } from "@/lib/format";
import type { Fight, Grudge, Profile } from "@/lib/types";
import { RULES, freshFighter, healBruises, ruleForWeek } from "./engine";
import { usableSkills } from "./skills";
import { chronicle } from "./cult";
import { drainEvents, emit } from "./outbox";

/**
 * Grudge matches. After three real fights between the same two people, either
 * can offer to settle it: best of three, games start automatically one after
 * another, first to two wins. A drawn game doesn't count toward the two, and
 * after five games it ends level. The result goes in the Chronicle.
 */

export const GRUDGE_AFTER = 3;
export const GRUDGE_TO_WIN = 2;
export const GRUDGE_MAX_GAMES = 5;

type Result = { ok: true } | { ok: false; error: string };

async function realFightsBetween(x: string, y: string) {
  const db = createAdminClient();
  const [{ count: one }, { count: two }] = await Promise.all([
    db.from("fights").select("id", { count: "exact", head: true }).eq("challenger_id", x).eq("opponent_id", y).eq("status", "finished").in("mode", ["live", "card"]),
    db.from("fights").select("id", { count: "exact", head: true }).eq("challenger_id", y).eq("opponent_id", x).eq("status", "finished").in("mode", ["live", "card"]),
  ]);
  return (one ?? 0) + (two ?? 0);
}

export async function openGrudge(x: string, y: string) {
  const db = createAdminClient();
  const { data } = await db.from("grudges").select("*").in("status", ["offered", "running"]).in("a_id", [x, y]).in("b_id", [x, y]);
  return ((data ?? []) as Grudge[]).find((g) => (g.a_id === x && g.b_id === y) || (g.a_id === y && g.b_id === x)) ?? null;
}

export async function grudgeStatus(meId: string, themId: string) {
  const [fights, open] = await Promise.all([realFightsBetween(meId, themId), openGrudge(meId, themId)]);
  return { fights, open, eligible: fights >= GRUDGE_AFTER && !open };
}

export async function offerGrudge(me: Profile, themId: string): Promise<Result> {
  const db = createAdminClient();
  const { data: them } = await db.from("profiles").select("*").eq("id", themId).maybeSingle<Profile>();
  if (!them || them.is_house || them.id === me.id) return { ok: false, error: "No grudge to settle there." };
  const s = await grudgeStatus(me.id, them.id);
  if (s.open) return { ok: false, error: "There's already a grudge match between you." };
  if (s.fights < GRUDGE_AFTER) return { ok: false, error: `Fight ${them.display_name ?? "@" + them.handle} ${GRUDGE_AFTER - s.fights} more times first.` };
  const { data, error } = await db.from("grudges").insert({ a_id: me.id, b_id: them.id }).select("id");
  if (error || !data?.length) return { ok: false, error: "There's already a grudge match between you." };
  await emit("grudge_offered", null, { grudge_id: (data[0] as { id: string }).id, from: me.id, to: them.id });
  await drainEvents();
  return { ok: true };
}

export async function respondGrudge(me: Profile, grudgeId: string, accept: boolean): Promise<Result & { fightId?: string }> {
  const db = createAdminClient();
  const { data: g } = await db.from("grudges").select("*").eq("id", grudgeId).maybeSingle<Grudge>();
  if (!g || g.b_id !== me.id || g.status !== "offered") return { ok: false, error: "That offer isn't open." };
  if (!accept) {
    await db.from("grudges").update({ status: "declined", finished_at: new Date().toISOString() }).eq("id", g.id).eq("status", "offered");
    return { ok: true };
  }
  const { data: flipped } = await db.from("grudges").update({ status: "running" }).eq("id", g.id).eq("status", "offered").select("id");
  if (!flipped?.length) return { ok: false, error: "That offer isn't open." };
  const fightId = await startGrudgeGame({ ...g, status: "running" });
  if (!fightId) {
    await db.from("grudges").update({ status: "offered" }).eq("id", g.id).eq("status", "running");
    return { ok: false, error: "Finish the fight you already have open with them first." };
  }
  return { ok: true, fightId };
}

/** Starts the next game. Sides alternate so nobody always opens. Returns null if a fight between them is already open. */
async function startGrudgeGame(g: Grudge, game = 1): Promise<string | null> {
  const db = createAdminClient();
  const [ax, bx] = game % 2 === 1 ? [g.a_id, g.b_id] : [g.b_id, g.a_id];
  const { data: ps } = await db.from("profiles").select("*").in("id", [ax, bx]);
  const a = (ps ?? []).find((p) => p.id === ax) as Profile | undefined;
  const b = (ps ?? []).find((p) => p.id === bx) as Profile | undefined;
  if (!a || !b) return null;
  const [skA, skB] = await Promise.all([usableSkills(a), usableSkills(b)]);
  const hours = (p: Profile) => (Date.now() - new Date(p.bruises_at).getTime()) / 3_600_000;
  const fa = freshFighter(healBruises(a.bruises, hours(a)), skA);
  const fb = freshFighter(healBruises(b.bruises, hours(b)), skB);
  const now = new Date().toISOString();
  const { data, error } = await db
    .from("fights")
    .insert({
      challenger_id: a.id,
      opponent_id: b.id,
      mode: "live",
      grudge_id: g.id,
      status: "active",
      a_skills: skA,
      b_skills: skB,
      rule_key: ruleForWeek(currentWeekStart()),
      turn_seconds: RULES.forfeitHours * 3600,
      current_round: 1,
      a_hp: fa.hp, a_max_hp: fa.maxHp, a_stamina: fa.stamina,
      b_hp: fb.hp, b_max_hp: fb.maxHp, b_stamina: fb.stamina,
      accepted_at: now,
      last_action_at: now,
    })
    .select("id");
  if (error || !data?.length) return null;
  const id = (data[0] as { id: string }).id;
  await emit("challenge_accepted", id, { from: b.id, to: a.id });
  return id;
}

/**
 * After any grudge game: recount from the fights themselves (so running this
 * twice can't double-count), then either finish the grudge or start the next game.
 */
export async function afterGrudgeFight(fight: Fight) {
  if (!fight.grudge_id) return;
  const db = createAdminClient();
  const { data: g } = await db.from("grudges").select("*").eq("id", fight.grudge_id).maybeSingle<Grudge>();
  if (!g || g.status !== "running") return;
  const { data: games } = await db.from("fights").select("id, winner_id, status").eq("grudge_id", g.id);
  const done = (games ?? []).filter((x) => x.status === "finished");
  const a_wins = done.filter((x) => x.winner_id === g.a_id).length;
  const b_wins = done.filter((x) => x.winner_id === g.b_id).length;
  const over = a_wins >= GRUDGE_TO_WIN || b_wins >= GRUDGE_TO_WIN || done.length >= GRUDGE_MAX_GAMES;

  if (!over) {
    await db.from("grudges").update({ a_wins, b_wins, games: done.length }).eq("id", g.id).eq("status", "running");
    const running = (games ?? []).some((x) => x.status === "active" || x.status === "pending");
    if (!running) await startGrudgeGame(g, done.length + 1);
    return;
  }

  const winner = a_wins > b_wins ? g.a_id : b_wins > a_wins ? g.b_id : null;
  const { data: flipped } = await db
    .from("grudges")
    .update({ status: "finished", a_wins, b_wins, games: done.length, winner_id: winner, finished_at: new Date().toISOString() })
    .eq("id", g.id)
    .eq("status", "running")
    .select("id");
  if (!flipped?.length) return;

  const { data: ps } = await db.from("profiles").select("id, handle, display_name").in("id", [g.a_id, g.b_id]);
  const pa = (ps ?? []).find((p) => p.id === g.a_id), pb = (ps ?? []).find((p) => p.id === g.b_id);
  const score = winner === g.b_id ? `${b_wins}–${a_wins}` : `${a_wins}–${b_wins}`;
  if (winner) {
    await db.from("scars").insert({ user_id: winner, kind: "grudge_settled", fight_id: fight.id });
    const [w, l] = winner === g.a_id ? [pa, pb] : [pb, pa];
    await chronicle({ key: `grudge:${g.id}`, kind: "grudge", subject_id: winner, other_id: winner === g.a_id ? g.b_id : g.a_id, fight_id: fight.id, line: `${name(w)} settled the grudge with ${name(l)}, ${score}.` });
  } else {
    await chronicle({ key: `grudge:${g.id}`, kind: "grudge", subject_id: g.a_id, other_id: g.b_id, fight_id: fight.id, line: `${name(pa)} and ${name(pb)} fought five times and settled nothing.` });
  }
  await emit("grudge_finished", fight.id, { grudge_id: g.id, a: g.a_id, b: g.b_id, winner, score });
}
