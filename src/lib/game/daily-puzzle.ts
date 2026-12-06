import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";
import { bestDefence, forcesWin, makePuzzle, type Puzzle } from "./puzzle";
import { isPlan, normalizeFighter, outcomeOf, playTurn, type Action, type Board } from "./ring.ts";

/** Today, as YYYY-MM-DD in UTC: the same puzzle for everyone. */
export const today = (now = new Date()) => now.toISOString().slice(0, 10);

export async function getPuzzle(day = today()): Promise<Puzzle | null> {
  const db = createAdminClient();
  const { data } = await db.from("daily_puzzles").select("puzzle").eq("day", day).maybeSingle<{ puzzle: Puzzle }>();
  if (data) return data.puzzle;
  const p = makePuzzle(day) ?? makePuzzle(`${day}:again`, 800);
  if (!p) return null;
  await db.from("daily_puzzles").insert({ day, puzzle: p }); // a racing insert is fine: same seed, same puzzle
  return p;
}

export interface SolveRow {
  user_id: string;
  day: string;
  attempts: number;
  solved_at: string | null;
  progress: { board: Board; first: Action[]; reply: Action[]; from?: Board } | null;
}

export async function solveRow(userId: string, day = today()): Promise<SolveRow | null> {
  const { data } = await createAdminClient().from("puzzle_solves").select("*").eq("user_id", userId).eq("day", day).maybeSingle<SolveRow>();
  return data;
}

/** Days in a row solved, ending today (or yesterday, if today isn't done yet). */
export async function streakOf(userId: string, now = new Date()): Promise<number> {
  const { data } = await createAdminClient().from("puzzle_solves").select("day, solved_at").eq("user_id", userId).order("day", { ascending: false }).limit(400);
  const solved = new Set(((data ?? []) as { day: string; solved_at: string | null }[]).filter((r) => r.solved_at).map((r) => dayOf(r.day)));
  let streak = 0;
  const d = new Date(`${today(now)}T00:00:00Z`);
  if (!solved.has(today(d))) d.setUTCDate(d.getUTCDate() - 1);
  while (solved.has(today(d))) {
    streak++;
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return streak;
}

export type PuzzleResult =
  | { ok: true; stage: "replied"; reply: Action[] }
  | { ok: true; stage: "solved" }
  | { ok: false; error: string };

/** Day column as YYYY-MM-DD, whether the driver hands back a string or a Date. */
const dayOf = (d: unknown) => (typeof d === "string" ? d.slice(0, 10) : today(new Date(d as Date)));

async function save(row: SolveRow | null, values: Omit<SolveRow, "user_id" | "day">, userId: string, day: string) {
  const db = createAdminClient();
  if (row) await db.from("puzzle_solves").update(values).eq("user_id", userId).eq("day", day);
  else await db.from("puzzle_solves").insert({ user_id: userId, day, ...values });
}

const fix = (b: Board): Board => ({ ...b, a: normalizeFighter(b.a), b: normalizeFighter(b.b) });

/** Play a turn of today's puzzle. Right first turn: the other fighter answers. Knockout on the second: solved. */
export async function playPuzzle(me: Profile, plan: unknown, day = today()): Promise<PuzzleResult> {
  // isPlan allows up to four actions: two, plus a surge and the extra one it buys.
  if (!isPlan(plan)) return { ok: false, error: "Pick your actions first." };
  const puzzle = await getPuzzle(day);
  if (!puzzle) return { ok: false, error: "There's no puzzle today. Come back tomorrow." };
  const row = await solveRow(me.id, day);
  if (row?.solved_at) return { ok: false, error: "You've already solved today's puzzle." };
  const board = fix(row?.progress?.board ?? puzzle.board);
  const second = !!row?.progress;

  let t;
  try {
    t = playTurn(board, plan);
  } catch {
    return { ok: false, error: "That move isn't possible from here." };
  }

  const fail = async (msg: string): Promise<PuzzleResult> => {
    await save(row, { attempts: (row?.attempts ?? 0) + 1, progress: null, solved_at: null }, me.id, day);
    return { ok: false, error: msg };
  };

  if (t.outcome.over && t.outcome.winner === puzzle.side && t.outcome.reason === "knockout") {
    await save(row, { attempts: (row?.attempts ?? 0) + 1, progress: { board: t.after, first: plan, reply: [], from: board }, solved_at: new Date().toISOString() }, me.id, day);
    return { ok: true, stage: "solved" };
  }
  if (second) return fail("Not a knockout. The position resets: try again from the start.");
  if (!forcesWin(board, plan)) return fail("They get out of that. Try again.");
  const reply = bestDefence(t.after);
  if (outcomeOf(reply.after).over) return fail("They get out of that. Try again.");
  await save(row, { attempts: row?.attempts ?? 0, progress: { board: reply.after, first: plan, reply: reply.plan }, solved_at: null }, me.id, day);
  return { ok: true, stage: "replied", reply: reply.plan };
}
