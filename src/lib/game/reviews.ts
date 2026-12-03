import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Fight, FightRound } from "@/lib/types";
import { fightEdges } from "./board";
import { endTurn, newBoard, normalizeFighter, type Action, type Board, type Side } from "./ring.ts";
import { reviewTurns, type FightReview, type PlayedTurn } from "./review";

/** The review of a finished fight for one of its fighters: computed once, then cached. */
export async function getReview(fight: Fight, userId: string): Promise<FightReview | null> {
  if (fight.status !== "finished") return null;
  const side: Side | null = fight.challenger_id === userId ? "a" : fight.opponent_id === userId ? "b" : null;
  if (!side) return null;
  const db = createAdminClient();
  const { data: cached } = await db.from("fight_reviews").select("review").eq("fight_id", fight.id).eq("user_id", userId).maybeSingle<{ review: FightReview }>();
  if (cached) return cached.review;

  const { data } = await db.from("fight_rounds").select("*").eq("fight_id", fight.id).order("round", { ascending: true });
  const rows = ((data ?? []) as FightRound[]).filter((r) => r.actor && r.board);
  if (!rows.length) return null;
  const turns: PlayedTurn[] = [];
  let before: Board = newBoard(fight.a_max_hp ?? 100, fight.b_max_hp ?? 100);
  const fix = (b: Board): Board => ({ ...b, a: normalizeFighter(b.a), b: normalizeFighter(b.b) });
  for (let i = 0; i < rows.length; ) {
    const turn = rows[i].turn ?? 0;
    const group: FightRound[] = [];
    while (i < rows.length && rows[i].turn === turn) group.push(rows[i++]);
    const mover = group[0].actor as Side;
    turns.push({
      turn,
      mover,
      before,
      plan: group.map((r) => (mover === "a" ? r.move_a : r.move_b) as Action),
      trapped: group.some((r) => Array.isArray(r.tags) && (r.tags as { kind: string }[]).some((t) => t.kind === "trapped")),
    });
    before = endTurn(fix(group[group.length - 1].board as Board));
  }
  const review = reviewTurns(turns, side, fightEdges(fight));
  await db.from("fight_reviews").insert({ fight_id: fight.id, user_id: userId, review });
  return review;
}
