import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { notify } from "@/lib/notify/notify";
import { name } from "@/lib/format";
import type { Fight, Profile } from "@/lib/types";
import { boardOf } from "./board";
import { ghostIsReady } from "./opponents";
import { chronicle } from "./cult";
import { resolveIfReady } from "./fight-service";
import { BUSINESS_CREDITS, BUSINESS_DAYS, CLOSER_DEFICIT, cornerBoard, deficitOf, isWalkout, walkerOf } from "./floor";

type Result = { ok: true; fightId: string } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });

export interface BusinessRun {
  practice_fight_id: string;
  origin_fight_id: string;
  fighter_id: string;
  start_deficit: number;
  won: boolean | null;
  created_at: string;
  finished_at: string | null;
}

/** Whether a walkout can still be finished: a real forfeit from the last week. */
export function isOpenBusiness(f: Fight, now = Date.now()) {
  return isWalkout(f) && !!f.finished_at && now - Date.parse(f.finished_at) < BUSINESS_DAYS * 86_400_000 && !!walkerOf(f);
}

/**
 * Step into the walker's corner of a forfeited real fight and play it out
 * against the winner's ghost, from the board where it stopped. A practice
 * fight that is never rated: the original result, both records and respect
 * stay exactly as they were.
 */
export async function startBusinessRun(user: Profile, originId: string): Promise<Result> {
  const db = createAdminClient();
  const { data: origin } = await db.from("fights").select("*").eq("id", originId).maybeSingle<Fight>();
  if (!origin || !isOpenBusiness(origin)) return fail("That fight isn't open to be finished.");
  const winnerId = origin.winner_id!;
  if (winnerId === user.id) return fail("You won this one. Somebody else has to finish it.");

  // Already on it: pick the run back up.
  const { data: mine } = await db.from("business_runs").select("practice_fight_id").eq("origin_fight_id", origin.id).eq("fighter_id", user.id).is("finished_at", null);
  if (mine?.length) return { ok: true, fightId: mine[0].practice_fight_id as string };

  const { data: winner } = await db.from("profiles").select("*").eq("id", winnerId).maybeSingle<Profile>();
  if (!winner) return fail("That fight isn't open to be finished.");
  if (!(await ghostIsReady(winner.id)).ready) return fail(`${name(winner)} hasn't left a ghost yet. Come back when they've fought a few more rounds.`);

  const walker = origin.winner_id === origin.challenger_id ? "b" : "a";
  const board = cornerBoard(boardOf(origin), walker);
  const now = new Date().toISOString();
  const { data, error } = await db
    .from("fights")
    .insert({
      challenger_id: user.id,
      opponent_id: winner.id,
      a_fighter_id: user.active_fighter_id ?? null,
      mode: "ghost",
      tier: 1,
      a_skills: walker === "a" ? origin.a_skills : origin.b_skills,
      b_skills: walker === "a" ? origin.b_skills : origin.a_skills,
      a_style: walker === "a" ? origin.a_style : origin.b_style,
      b_style: walker === "a" ? origin.b_style : origin.a_style,
      rule_key: origin.rule_key,
      rated: false,
      status: "active",
      current_round: board.turn,
      a_hp: board.a.hp, a_max_hp: board.a.maxHp, a_stamina: board.a.stamina,
      b_hp: board.b.hp, b_max_hp: board.b.maxHp, b_stamina: board.b.stamina,
      a_counter: board.a.counter, b_counter: board.b.counter,
      board,
      accepted_at: now,
      last_action_at: now,
    })
    .select("id")
    .single();
  if (error?.code === "23505") return fail(`You already have a fight going with ${name(winner)}. Finish that one first.`);
  if (error || !data) return fail("Couldn't open the fight. Try again.");
  const fightId = data.id as string;
  const { error: runError } = await db.from("business_runs").insert({
    practice_fight_id: fightId,
    origin_fight_id: origin.id,
    fighter_id: user.id,
    start_deficit: deficitOf(board),
  });
  if (runError) {
    await db.from("fights").delete().eq("id", fightId);
    return fail("Couldn't open the fight. Try again.");
  }
  // If the ghost's corner was due to move, it moves now.
  if (board.toMove === "b") await resolveIfReady(fightId);
  return { ok: true, fightId };
}

/**
 * After a practice fight ends: if it was a run at a walkout, record the
 * result. A win from far enough behind earns the Closer scar and a line in
 * the Chronicle, and the fighter who walked out hears who finished their fight.
 * Safe to run twice (keys and primary keys make repeats no-ops).
 */
export async function afterBusinessRun(fight: Fight) {
  if (fight.mode !== "ghost" || fight.status !== "finished") return;
  const db = createAdminClient();
  const { data: run } = await db.from("business_runs").select("*").eq("practice_fight_id", fight.id).maybeSingle<BusinessRun>();
  if (!run) return;
  const won = fight.winner_id === run.fighter_id;
  if (run.finished_at === null) {
    await db.from("business_runs").update({ won, finished_at: fight.finished_at ?? new Date().toISOString() }).eq("practice_fight_id", fight.id);
  }
  if (!won) return;

  const { data: origin } = await db.from("fights").select("*").eq("id", run.origin_fight_id).maybeSingle<Fight>();
  const walkerId = origin ? walkerOf(origin) : null;
  const ids = [run.fighter_id, walkerId, origin?.winner_id].filter((x): x is string => !!x);
  const { data: ps } = await db.from("profiles").select("*").in("id", ids);
  const people = new Map(((ps ?? []) as Profile[]).map((p) => [p.id, p]));
  const me = people.get(run.fighter_id);
  const walker = walkerId ? people.get(walkerId) : undefined;

  if (run.start_deficit >= CLOSER_DEFICIT && me) {
    await db.from("scars").insert({ user_id: me.id, kind: "closer", fight_id: fight.id });
    await chronicle({
      key: `closer:${run.origin_fight_id}:${me.id}`,
      kind: "closer",
      subject_id: me.id,
      other_id: walkerId,
      fight_id: run.origin_fight_id,
      line: `${name(me)} finished what ${name(walker)} walked out of, from ${run.start_deficit} health down, against ${name(people.get(origin?.winner_id ?? ""))}'s ghost.`,
    });
  }
  if (walker && me && walker.id !== me.id && !walker.is_house) {
    await notify({
      userId: walker.id,
      kind: "business_finished",
      title: `${name(me)} finished your fight`,
      body: `You walked out on ${name(people.get(origin?.winner_id ?? ""))}. ${name(me)} stepped into your corner and won it.`,
      link: `/floor`,
      dedupe: `business:${run.origin_fight_id}:${me.id}`,
    });
  }
}

/** Runs at the given walkouts: who won each (first BUSINESS_CREDITS, earliest first) and the viewer's own run, if any. */
export async function businessFor(originIds: string[], viewerId: string) {
  const out = new Map<string, { winners: string[]; mine: BusinessRun | null; tries: number }>();
  for (const id of originIds) out.set(id, { winners: [], mine: null, tries: 0 });
  if (!originIds.length) return out;
  const { data } = await createAdminClient()
    .from("business_runs")
    .select("*")
    .in("origin_fight_id", originIds)
    .order("created_at", { ascending: true });
  for (const r of (data ?? []) as BusinessRun[]) {
    const e = out.get(r.origin_fight_id)!;
    e.tries++;
    if (r.won && e.winners.length < BUSINESS_CREDITS && !e.winners.includes(r.fighter_id)) e.winners.push(r.fighter_id);
    if (r.fighter_id === viewerId && (!e.mine || r.finished_at === null)) e.mine = r;
  }
  return out;
}
