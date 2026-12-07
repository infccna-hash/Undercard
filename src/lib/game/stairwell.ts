import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Fight, Profile } from "@/lib/types";
import { fightEdges } from "./board";
import { allow, SLOW_DOWN } from "./safety";
import { postForMark } from "./wall";
import { isPlan, type Action, type Board, type Side } from "./ring";
import { CARVE_AT, CARVE_MIN_FIGHTS, gradePlan, isCaption, turnSnapshots, type CaptionKey, type Grade, type RoundBeat } from "./stairwell-rules";

type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });

export interface Mark {
  id: string;
  author_id: string;
  fight_id: string;
  turn: number;
  side: Side;
  board: Board;
  setup: { a_skills: string[]; b_skills: string[]; rule_key: string | null; a_style: string | null; b_style: string | null; opponent_id: string; mode: string };
  played: Action[];
  caption: CaptionKey;
  chapter_id: string | null;
  carved_at: string | null;
  created_at: string;
}

export interface MarkAnswer {
  mark_id: string;
  fighter_id: string;
  plan: Action[];
  grade: Grade;
  counts: boolean;
  created_at: string;
}

const sideOf = (f: Fight, userId: string): Side | null => (f.challenger_id === userId ? "a" : f.opponent_id === userId ? "b" : null);

/** The turns a fighter played in one of their finished fights, each with the board before it. */
export async function myTurns(userId: string, fightId: string) {
  const db = createAdminClient();
  const { data: fight } = await db.from("fights").select("*").eq("id", fightId).maybeSingle<Fight>();
  if (!fight || fight.status !== "finished" || fight.simultaneous) return null;
  const side = sideOf(fight, userId);
  if (!side) return null;
  // A ghost fight against your ghost was played by your ghost, not you.
  if (fight.mode === "ghost" && side === "b") return null;
  const { data } = await db
    .from("fight_rounds")
    .select("round, turn, actor, move_a, move_b, board")
    .eq("fight_id", fight.id)
    .order("round", { ascending: true });
  const snaps = turnSnapshots({ a: fight.a_max_hp ?? 100, b: fight.b_max_hp ?? 100 }, (data ?? []) as RoundBeat[]);
  return { fight, side, turns: snaps.filter((s) => s.side === side) };
}

/** Put one of your turns on the wall. */
export async function postMark(user: Profile, fightId: string, turn: number, caption: string): Promise<{ ok: true; id: string } | Fail> {
  if (!isCaption(caption)) return fail("Pick a line to go with it.");
  const mine = await myTurns(user.id, fightId);
  if (!mine) return fail("You can only mark a finished fight you played.");
  const snap = mine.turns.find((t) => t.turn === turn);
  if (!snap) return fail("That isn't one of your turns.");
  if (!(await allow("mark", user.id))) return fail(SLOW_DOWN.mark);
  const db = createAdminClient();
  const { data: membership } = await db.from("chapter_members").select("chapter_id").eq("user_id", user.id).maybeSingle();
  const f = mine.fight;
  const { data, error } = await db
    .from("marks")
    .insert({
      author_id: user.id,
      fight_id: f.id,
      turn,
      side: snap.side,
      board: snap.board,
      setup: {
        a_skills: f.a_skills, b_skills: f.b_skills, rule_key: f.rule_key, a_style: f.a_style, b_style: f.b_style,
        opponent_id: snap.side === "a" ? f.opponent_id : f.challenger_id, mode: f.mode,
      },
      played: snap.played,
      caption,
      chapter_id: (membership?.chapter_id as string | undefined) ?? null,
    })
    .select("id")
    .single();
  if (error?.code === "23505") return fail("That turn is already on the wall.");
  if (error || !data) return fail("Couldn't leave the mark. Try again.");
  await postForMark({ id: data.id as string, author_id: user.id, chapter_id: (membership?.chapter_id as string | undefined) ?? null });
  return { ok: true, id: data.id as string };
}

export const markEdges = (m: Pick<Mark, "setup">) => fightEdges(m.setup);

/** Answer a mark with what you'd have played. One answer per fighter; the author can't answer their own. */
export async function answerMark(user: Profile, markId: string, plan: unknown): Promise<{ ok: true; grade: Grade } | Fail> {
  if (!isPlan(plan)) return fail("Pick one or two actions.");
  const db = createAdminClient();
  const { data: mark } = await db.from("marks").select("*").eq("id", markId).maybeSingle<Mark>();
  if (!mark) return fail("That mark is gone.");
  if (mark.author_id === user.id) return fail("You played this one. Let the others answer.");
  const graded = gradePlan(mark.board, plan, markEdges(mark));
  if (!graded) return fail("You can't play that from here.");
  if (!(await allow("mark_answer", user.id))) return fail(SLOW_DOWN.mark_answer);
  const counts = user.wins + user.losses + user.draws >= CARVE_MIN_FIGHTS;
  const { error } = await db.from("mark_answers").insert({ mark_id: mark.id, fighter_id: user.id, plan, grade: graded.grade, counts });
  if (error?.code === "23505") return fail("You've already answered this one.");
  if (error) return fail("Couldn't send your answer. Try again.");
  if (!mark.carved_at && counts) {
    const { count } = await db.from("mark_answers").select("fighter_id", { count: "exact", head: true }).eq("mark_id", mark.id).eq("counts", true);
    if ((count ?? 0) >= CARVE_AT) await db.from("marks").update({ carved_at: new Date().toISOString() }).eq("id", mark.id).is("carved_at", null);
  }
  return { ok: true, grade: graded.grade };
}

/** Finished fights a fighter can mark (newest first), for the "leave a mark" list. */
export async function markableFights(userId: string, limit = 8) {
  const { data } = await createAdminClient()
    .from("fights")
    .select("*")
    .eq("status", "finished")
    .or(`challenger_id.eq.${userId},opponent_id.eq.${userId}`)
    .order("finished_at", { ascending: false })
    .limit(limit * 2);
  return ((data ?? []) as Fight[]).filter((f) => !f.simultaneous && !(f.mode === "ghost" && f.opponent_id === userId)).slice(0, limit);
}

/**
 * Every answer to these marks, as a viewer may see them: who answered and how
 * they were graded, always; the plan itself only on marks the viewer wrote or
 * has answered. Players can't read other answers from the database directly.
 */
export async function answersFor(markIds: string[], viewer: { id: string }, authors: Map<string, string>): Promise<MarkAnswer[]> {
  if (!markIds.length) return [];
  const { data } = await createAdminClient().from("mark_answers").select("*").in("mark_id", markIds).order("created_at", { ascending: true });
  const rows = (data ?? []) as MarkAnswer[];
  const open = new Set(markIds.filter((id) => authors.get(id) === viewer.id));
  for (const r of rows) if (r.fighter_id === viewer.id) open.add(r.mark_id);
  return rows.map((r) => (open.has(r.mark_id) ? r : { ...r, plan: [] }));
}
