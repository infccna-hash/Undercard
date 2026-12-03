/**
 * The ring through the real fight service: turns alternate, the board is
 * stored and logged, house fighters answer at once, combos are discovered.
 */
import { RULES } from "@/lib/game/engine";
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import * as svc from "@/lib/game/fight-service";
import { closeIn, playOutAs } from "@/test/ring-helpers";
import { RING } from "@/lib/game/ring";
import type { Fight } from "@/lib/types";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});
const fight = async (id: string) => (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];

async function live(prefix: string) {
  const a = await makeFighter(h, `${prefix}_a`);
  const b = await makeFighter(h, `${prefix}_b`);
  const c = await svc.createChallenge(a, b.handle);
  await svc.acceptChallenge(b, c.fightId!);
  return { a, b, id: c.fightId! };
}

describe("the ring in fights", () => {
  it("a fight starts on the starting squares with the challenger to move", async () => {
    const { id } = await live("start");
    const board = svc.boardOf(await fight(id));
    expect([board.a.pos, board.b.pos]).toEqual([RING.startA, RING.startB]);
    expect(board.toMove).toBe("a");
    expect(board.turn).toBe(1);
  });

  it("turns alternate, each action is logged with the board after it, and stats stay in sync", async () => {
    const { a, b, id } = await live("alt");
    expect((await svc.submitMove(a, id, "advance")).ok).toBe(true);
    expect((await svc.submitMove(b, id, ["advance", "strike"])).ok).toBe(true);
    const f = await fight(id);
    const board = svc.boardOf(f);
    expect(f.current_round).toBe(3);
    expect(board.toMove).toBe("a");
    expect([board.a.pos, board.b.pos]).toEqual([2, 4]);
    expect(f.a_hp).toBe(RULES.baseHp - 8);
    expect(board.a.hp).toBe(f.a_hp);
    const rows = await h.sql<{ round: number; turn: number; beat: number; actor: string; move_a: string; move_b: string; damage_to_a: number; board: { a: { pos: number } } }>(
      `select * from fight_rounds where fight_id = $1 order by round`, [id],
    );
    expect(rows.map((r) => [r.turn, r.beat, r.actor, r.actor === "a" ? r.move_a : r.move_b])).toEqual([
      [1, 1, "a", "advance"], [2, 1, "b", "advance"], [2, 2, "b", "strike"],
    ]);
    expect(rows[0].move_b).toBe("wait");
    expect(rows[2].damage_to_a).toBe(8);
    expect(rows[0].board.a.pos).toBe(2);
  });

  it("the guard and counters are stored on the board and carried into the next turn", async () => {
    const { a, b, id } = await live("ctr");
    await closeIn(h, id, { toMove: "a" });
    await svc.submitMove(a, id, "block");
    await svc.submitMove(b, id, ["heavy"]);
    let f = await fight(id);
    expect(svc.boardOf(f).a.counter).toBe(true);
    expect(f.a_counter).toBe(true);
    expect(f.a_hp).toBe(RULES.baseHp - 4);
    await svc.submitMove(a, id, ["strike"]);
    f = await fight(id);
    expect(f.b_hp).toBe(RULES.baseHp - Math.floor((8 + RING.openBonus) * 1.5)); // into the opening, with the counter
    expect(svc.boardOf(f).a.counter).toBe(false);
  });

  it("landing a named combo records a secret discovery only its owner can see", async () => {
    const { a, b, id } = await live("disc");
    await closeIn(h, id, { toMove: "a" });
    await svc.submitMove(a, id, "strike"); // turn 1: one action
    await svc.submitMove(b, id, "rest");
    await svc.submitMove(a, id, ["strike", "heavy"]);
    expect(await h.sql(`select combo from combo_discoveries where user_id = $1`, [a.id])).toEqual([{ combo: "one_two_bomb" }]);
    expect((await h.as(a.id).from("combo_discoveries").select("*")).data).toHaveLength(1);
    expect((await h.as(b.id).from("combo_discoveries").select("*")).data).toEqual([]);
  });

  it("a stale or impossible move is refused with a reason", async () => {
    const { a, id } = await live("why");
    expect(((await svc.submitMove(a, id, "grapple")) as { error?: string }).error).toMatch(/out of reach/);
    expect((await svc.submitMove(a, id, [])).ok).toBe(false);
    expect((await svc.submitMove(a, id, ["advance", "advance", "advance"])).ok).toBe(false);
  });

  it("house fighters answer at once, and a practice fight always reaches an end", async () => {
    const me = await makeFighter(h, "practice_ring");
    const s = await svc.startPracticeFight(me, "haymaker", "house");
    const after = await svc.submitMove(me, s.fightId!, "advance");
    expect(after.ok).toBe(true);
    const f1 = await fight(s.fightId!);
    expect(svc.boardOf(f1).toMove).toBe("a"); // Haymaker already moved
    expect(f1.current_round).toBe(3);
    const f = await playOutAs(h, s.fightId!, me);
    expect(f.status).toBe("finished");
    const theirs = await h.sql<{ beats: string[] }>(`select beats from fight_moves where fight_id = $1 and fighter_id <> $2`, [s.fightId, me.id]);
    // Two actions a turn, three with a surge (which is itself logged as a beat).
    expect(theirs.filter((m) => { const acts = m.beats.filter((x) => x !== "surge").length; return acts < 1 || acts > (m.beats.includes("surge") ? 3 : 2); })).toEqual([]);
  });

  it("goes the distance: after the last turn the judges decide", async () => {
    const { a, b, id } = await live("dist");
    await h.sql(`update fights set current_round = $2 where id = $1`, [id, RING.maxTurns]);
    const { setBoard } = await import("@/test/ring-helpers");
    await setBoard(h, id, (bd) => { bd.turn = RING.maxTurns; bd.b.hp = 60; });
    await svc.submitMove(a, id, ["block"]);
    const f = await fight(id);
    expect(f.status).toBe("finished");
    expect(f.end_reason).toBe("decision");
    expect(f.winner_id).toBe(a.id);
    void b;
  });
});

describe("'Your move' nudges", () => {
  const inbox = (id: string) => h.sql<{ title: string }>(`select title from notifications where user_id = $1 and kind = 'turn_resolved'`, [id]);

  it("go to whoever is up next, never to the fighter who just moved, even if the event doesn't say whose move it is", async () => {
    const { a, b, id } = await live("nudge");
    // An event written by an older settle_turn carries no to_move.
    await h.sql(`insert into events (kind, fight_id, payload) values ('turn_resolved', $1, '{"turn": 1}')`, [id]);
    await svc.submitMove(a, id, "advance");
    expect(await inbox(a.id)).toHaveLength(0);
    expect(await inbox(b.id)).toHaveLength(1);
  });

  it("are dropped when the fight has already moved on before they're sent", async () => {
    const { a, b, id } = await live("stale");
    await svc.submitMove(a, id, "advance");
    await svc.submitMove(b, id, ["advance", "block"]);
    // A late copy of turn 1's event: B already answered, so nobody is nudged for it.
    await h.sql(`insert into events (kind, fight_id, payload) values ('turn_resolved', $1, '{"turn": 1, "to_move": "b"}')`, [id]);
    const { drainEvents } = await import("@/lib/game/outbox");
    await drainEvents();
    expect(await inbox(b.id)).toHaveLength(1); // only the original
    expect(await inbox(a.id)).toHaveLength(1); // for turn 2
  });
});
