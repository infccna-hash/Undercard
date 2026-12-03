import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import { blitzStatus, joinBlitz, leaveBlitz } from "@/lib/game/blitz";
import type { Fight } from "@/lib/types";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});

describe("blitz matchmaking", () => {
  it("the first in line waits; the next one is paired with them and the fight starts at once", async () => {
    const a = await makeFighter(h, "bq_a");
    const b = await makeFighter(h, "bq_b");
    expect(await joinBlitz(a)).toEqual({ waiting: true, others: 0 });
    expect(await blitzStatus(a)).toEqual({ waiting: true, others: 0 });
    const r = await joinBlitz(b);
    expect("fightId" in r).toBe(true);
    const id = (r as { fightId: string }).fightId;
    const f = (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];
    expect([f.status, f.quick, f.turn_seconds]).toEqual(["active", true, 45]);
    expect(new Set([f.challenger_id, f.opponent_id])).toEqual(new Set([a.id, b.id]));
    // a's waiting screen finds it, and nobody is left in the queue.
    expect(await blitzStatus(a)).toEqual({ fightId: id });
    expect(await h.sql(`select * from blitz_queue`)).toEqual([]);
  });

  it("people who've blocked each other are never paired; someone who left or went quiet isn't either", async () => {
    const a = await makeFighter(h, "bb_a");
    const b = await makeFighter(h, "bb_b");
    const c = await makeFighter(h, "bb_c");
    await h.sql(`insert into blocks (blocker_id, blocked_id) values ($1, $2)`, [a.id, b.id]);
    await joinBlitz(a);
    expect(await joinBlitz(b)).toEqual({ waiting: true, others: 1 });
    await leaveBlitz(a);
    await h.sql(`update blitz_queue set seen_at = now() - interval '5 minutes' where user_id = $1`, [b.id]);
    expect(await joinBlitz(c)).toEqual({ waiting: true, others: 0 });
    expect(await blitzStatus(b)).toEqual({ waiting: false }); // dropped as stale
  });
});

describe("the crowd", () => {
  it("anyone can react while a fight is on (rate limited), and not once the crowd has gone home", async () => {
    const { react, crowdTotals } = await import("@/lib/game/crowd");
    const svc = await import("@/lib/game/fight-service");
    const a = await makeFighter(h, "cr_a");
    const b = await makeFighter(h, "cr_b");
    const fan = await makeFighter(h, "cr_fan");
    const c = await svc.createChallenge(a, b.handle);
    await svc.acceptChallenge(b, c.fightId!);
    expect(await react(fan, c.fightId!, "fire")).toEqual({ ok: true });
    expect((await react(fan, c.fightId!, "boo")).ok).toBe(false);
    for (let i = 0; i < 19; i++) await react(fan, c.fightId!, "clap");
    expect((await react(fan, c.fightId!, "clap")).ok).toBe(false); // 20 a minute
    expect((await crowdTotals(c.fightId!)).fire).toBe(1);
    await h.sql(`update fights set status = 'finished', finished_at = now() - interval '2 hours' where id = $1`, [c.fightId]);
    expect((await react(a, c.fightId!, "fire")).ok).toBe(false);
  });
});
