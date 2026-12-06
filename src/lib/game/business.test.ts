/**
 * Unfinished Business: stepping into a walker's corner of a forfeited real
 * fight and finishing it against the winner's ghost.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import { finishByKo, playOutAs } from "@/test/ring-helpers";
import * as svc from "@/lib/game/fight-service";
import { startBusinessRun, businessFor } from "@/lib/game/business";
import { cornerBoard, deficitOf } from "@/lib/game/floor";
import { newBoard, RING } from "@/lib/game/ring";
import type { Fight, Profile } from "@/lib/types";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});

const fight = async (id: string) => (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];

async function veteran(handle: string) {
  const v = await makeFighter(h, handle);
  for (const opp of ["coin_flip", "the_wall"]) await playOutAs(h, (await svc.startPracticeFight(v, opp, "house")).fightId!, v);
  return v;
}

/** A finished real fight that `walker` forfeited to `winner`, frozen with the walker on `walkerHp`. */
async function walkout(walker: Profile, winner: Profile, opts: { walkerSide?: "a" | "b"; walkerHp?: number; hoursAgo?: number; mode?: string } = {}) {
  const side = opts.walkerSide ?? "a";
  const board = { ...newBoard(100, 100), turn: 6, steps: 10 };
  board.toMove = side;
  board[side].hp = opts.walkerHp ?? 40;
  board[side].pos = side === "a" ? 1 : 5;
  board[side === "a" ? "b" : "a"].pos = side === "a" ? 3 : 4;
  const [ch, op] = side === "a" ? [walker, winner] : [winner, walker];
  const rows = await h.sql<Fight>(
    `insert into fights (challenger_id, opponent_id, status, mode, current_round, winner_id, end_reason,
       a_hp, a_max_hp, b_hp, b_max_hp, a_stamina, b_stamina, board, rated, respect_delta_a, respect_delta_b, finished_at, accepted_at)
     values ($1, $2, 'finished', $3, 6, $4, 'forfeit', $5, 100, $6, 100, 5, 5, $7::jsonb, true, 7, -7,
       now() - make_interval(hours => $8::int), now() - interval '10 days')
     returning *`,
    [ch.id, op.id, opts.mode ?? "live", winner.id, board.a.hp, board.b.hp, JSON.stringify(board), opts.hoursAgo ?? 1],
  );
  return rows[0];
}

describe("the corner board", () => {
  it("keeps side a as it is, and turns side b around", () => {
    const b = { ...newBoard(100, 100), turn: 4 };
    b.a.hp = 70; b.b.hp = 30; b.a.pos = 2; b.b.pos = 5; b.toMove = "b"; b.b.trap = true;
    expect(cornerBoard(b, "a").a.hp).toBe(70);
    const t = cornerBoard(b, "b");
    expect([t.a.hp, t.b.hp]).toEqual([30, 70]);
    expect([t.a.pos, t.b.pos]).toEqual([RING.squares - 1 - 5, RING.squares - 1 - 2]);
    expect(t.toMove).toBe("a");
    expect(t.a.trap).toBe(false);
    expect(deficitOf(t)).toBe(40);
  });
});

describe("unfinished business", () => {
  it("opens a practice fight from the frozen board and leaves the original alone", async () => {
    const champ = await veteran("champ");
    const walker = await makeFighter(h, "walker");
    const me = await makeFighter(h, "stepper");
    const origin = await walkout(walker, champ, { walkerSide: "b", walkerHp: 35 });

    const res = await startBusinessRun(me, origin.id);
    expect(res.ok).toBe(true);
    const run = await fight((res as { fightId: string }).fightId);
    expect(run).toMatchObject({ challenger_id: me.id, opponent_id: champ.id, mode: "ghost", rated: false, status: "active", current_round: 6 });
    expect([run.a_hp, run.b_hp]).toEqual([35, 100]);

    // Same run again: picked back up, not a second fight.
    const again = await startBusinessRun(me, origin.id);
    expect(again).toEqual(res);

    const after = await fight(origin.id);
    expect(after).toMatchObject({ status: "finished", winner_id: champ.id, end_reason: "forfeit", respect_delta_a: 7, respect_delta_b: -7 });
  });

  it("a win from far behind earns the Closer, a Chronicle line, and tells the walker", async () => {
    const champ = await veteran("champ2");
    const walker = await makeFighter(h, "walker2");
    const me = await makeFighter(h, "closer");
    const origin = await walkout(walker, champ, { walkerHp: 30 });
    const res = await startBusinessRun(me, origin.id);
    expect(res.ok).toBe(true);
    const id = (res as { fightId: string }).fightId;
    await finishByKo(h, id, me);
    expect((await fight(id)).winner_id).toBe(me.id);
    await (await import("@/lib/game/outbox")).drainEvents();

    expect(await h.sql(`select kind from scars where user_id = $1 and kind = 'closer'`, [me.id])).toHaveLength(1);
    expect(await h.sql(`select key from chronicle where kind = 'closer' and subject_id = $1`, [me.id])).toHaveLength(1);
    expect(await h.sql(`select title from notifications where user_id = $1 and kind = 'business_finished'`, [walker.id])).toHaveLength(1);
    const [row] = await h.sql<{ won: boolean }>(`select won from business_runs where practice_fight_id = $1`, [id]);
    expect(row.won).toBe(true);
    const credits = await businessFor([origin.id], walker.id);
    expect(credits.get(origin.id)?.winners).toEqual([me.id]);
    // The original stands.
    expect((await fight(origin.id)).winner_id).toBe(champ.id);
  });

  it("no Closer for a win that started ahead", async () => {
    const champ = await veteran("champ3");
    const walker = await makeFighter(h, "walker3");
    const me = await makeFighter(h, "easy");
    const origin = await walkout(walker, champ, { walkerHp: 100 });
    await h.sql(`update fights set board = jsonb_set(board, '{b,hp}', '60'), b_hp = 60 where id = $1`, [origin.id]);
    const res = await startBusinessRun(me, origin.id);
    expect(res.ok).toBe(true);
    await finishByKo(h, (res as { fightId: string }).fightId, me);
    await (await import("@/lib/game/outbox")).drainEvents();
    expect(await h.sql(`select kind from scars where user_id = $1 and kind = 'closer'`, [me.id])).toHaveLength(0);
  });

  it("refuses the winner, stale walkouts, practice fights and missing ghosts", async () => {
    const champ = await veteran("champ4");
    const walker = await makeFighter(h, "walker4");
    const me = await makeFighter(h, "late");
    expect((await startBusinessRun(champ, (await walkout(walker, champ)).id)).ok).toBe(false);
    expect((await startBusinessRun(me, (await walkout(walker, champ, { hoursAgo: 8 * 24 })).id)).ok).toBe(false);
    expect((await startBusinessRun(me, (await walkout(walker, champ, { mode: "ghost" })).id)).ok).toBe(false);
    const noGhost = await makeFighter(h, "fresh_winner");
    const res = await startBusinessRun(me, (await walkout(walker, noGhost)).id);
    expect(res.ok).toBe(false);
  });

  it("signed-in players can read runs but not write them", async () => {
    const me = await makeFighter(h, "sneaky");
    const res = await h.as(me.id).from("business_runs").insert({ practice_fight_id: me.id, origin_fight_id: me.id, fighter_id: me.id, start_deficit: 99 });
    expect(res.error).not.toBeNull();
  });
});
