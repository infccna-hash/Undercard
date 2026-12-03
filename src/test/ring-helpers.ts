/** Test helpers for setting up positions in the ring directly in the database. */
import { boardOf } from "@/lib/game/fight-service";
import type { Board, Fighter, Side } from "@/lib/game/ring";
import type { Fight } from "@/lib/types";
import type { Harness } from "./pg-supabase";

export async function setBoard(h: Harness, id: string, patch: (b: Board & { steps: number }) => void) {
  const f = (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];
  const b = boardOf(f);
  patch(b);
  await h.sql(`update fights set board = $2::jsonb, a_hp = $3, b_hp = $4, a_stamina = $5, b_stamina = $6 where id = $1`, [
    id, JSON.stringify(b), b.a.hp, b.b.hp, b.a.stamina, b.b.stamina,
  ]);
}

/**
 * Toe to toe in the middle of the ring (a on square 3, b on 4), `toMove` up,
 * and whatever else you want changed on either fighter. On turn 1 the mover
 * only gets one action.
 */
export async function closeIn(h: Harness, id: string, opts: { toMove?: Side; a?: Partial<Fighter>; b?: Partial<Fighter> } = {}) {
  await setBoard(h, id, (b) => {
    b.a = { ...b.a, pos: 2, ...opts.a };
    b.b = { ...b.b, pos: 3, ...opts.b };
    b.toMove = opts.toMove ?? b.toMove;
  });
}

/** Ends a fight on the spot: `winner` to move, toe to toe, the other fighter on 5 health, one strike. */
export async function finishByKo(h: Harness, id: string, winner: { id: string }) {
  const f = (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];
  const side: Side = f.challenger_id === winner.id ? "a" : "b";
  const down = { hp: 5, guard: false };
  await closeIn(h, id, side === "a" ? { toMove: "a", b: down } : { toMove: "b", a: down });
  const { submitMove } = await import("@/lib/game/fight-service");
  const res = await submitMove(winner as never, id, "strike");
  if (!res.ok) throw new Error(res.error);
}

/** Plays out a fight for `user` with a one-turn thinker until it ends or `maxTurns` of theirs pass. */
export async function playOutAs(h: Harness, id: string, user: { id: string }, maxTurns = 30) {
  const { submitMove } = await import("@/lib/game/fight-service");
  const { choosePlan } = await import("@/lib/game/ring-ai");
  for (let i = 0; i < maxTurns; i++) {
    const f = (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];
    if (f.status !== "active") return f;
    const b = boardOf(f);
    const res = await submitMove(user as never, id, choosePlan(b, { depth: 1, noise: 0 }));
    if (!res.ok) throw new Error(res.error);
  }
  return (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];
}
