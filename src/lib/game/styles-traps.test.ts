/**
 * Fighting styles, the one secret trap, the post-fight review and the daily
 * puzzle, through the real services and database.
 */
import { RULES } from "@/lib/game/engine";
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import * as svc from "@/lib/game/fight-service";
import { closeIn, finishByKo, setBoard } from "@/test/ring-helpers";
import { RING, newBoard, playTurn } from "@/lib/game/ring";
import { getReview } from "@/lib/game/reviews";
import { reviewTurns, grade } from "@/lib/game/review";
import { forcesWin, makePuzzle } from "@/lib/game/puzzle";
import { getPuzzle, playPuzzle, solveRow, streakOf, today } from "@/lib/game/daily-puzzle";
import type { Fight } from "@/lib/types";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});
const fight = async (id: string) => (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];

async function live(prefix: string, aExtra = {}, bExtra = {}) {
  const a = await makeFighter(h, `${prefix}_a`, aExtra);
  const b = await makeFighter(h, `${prefix}_b`, bExtra);
  const c = await svc.createChallenge(a, b.handle);
  await svc.acceptChallenge(b, c.fightId!);
  return { a, b, id: c.fightId! };
}

describe("fighting styles in fights", () => {
  it("each fighter's style is fixed when the fight starts, and only they get its signature", async () => {
    const { a, b, id } = await live("sty", { style: "wrestler" }, { style: "outfighter" });
    const f = await fight(id);
    expect([f.a_style, f.b_style]).toEqual(["wrestler", "outfighter"]);
    await h.sql(`update profiles set style = 'brawler' where id = $1`, [a.id]); // changing later doesn't touch this fight
    expect((await fight(id)).a_style).toBe("wrestler");
    await closeIn(h, id, { toMove: "a" });
    expect(((await svc.submitMove(a, id, "long_jab")) as { error?: string }).error).toMatch(/style/);
    expect((await svc.submitMove(a, id, "throw")).ok).toBe(true);
    const after = svc.boardOf(await fight(id));
    expect([after.a.pos, after.b.pos]).toEqual([3, 2]); // swapped squares
    void b;
  });
});

describe("the one trap", () => {
  it("springs on the action it was set for: no effect, 8 damage, turn over; only the trapper can read it", async () => {
    const { a, b, id } = await live("trap");
    await closeIn(h, id, { toMove: "a" });
    expect((await svc.submitMove(a, id, ["block"], "strike")).ok).toBe(true);
    let f = await fight(id);
    expect(svc.boardOf(f).a.trap).toBe(true);
    expect((await h.as(a.id).from("fight_traps").select("action")).data).toEqual([{ action: "strike" }]);
    expect((await h.as(b.id).from("fight_traps").select("action")).data).toEqual([]);

    expect((await svc.submitMove(b, id, ["strike", "heavy"])).ok).toBe(true);
    f = await fight(id);
    const board = svc.boardOf(f);
    expect(f.b_hp).toBe(RULES.baseHp - RING.trapDamage);
    expect(f.a_hp).toBe(RULES.baseHp); // the heavy never happened
    expect(board.toMove).toBe("a");
    expect(board.a.trap).toBe(false);
    expect(board.a.trapUsed).toBe(true);
  });

  it("a trap that doesn't spring is gone after their turn, and you only get one", async () => {
    const { a, b, id } = await live("trap2");
    await closeIn(h, id, { toMove: "a" });
    await svc.submitMove(a, id, ["block"], "throw");
    await svc.submitMove(b, id, ["strike"]);
    let f = await fight(id);
    expect(svc.boardOf(f).a.trap).toBe(false);
    expect(f.a_hp).toBeLessThan(RULES.baseHp);
    expect(((await svc.submitMove(a, id, ["block"], "strike")) as { error?: string }).error).toMatch(/already used/);
    expect(((await svc.submitMove(a, id, ["block"], "block")) as { error?: string }).error).toMatch(/trap/);
    f = await fight(id);
    expect(svc.boardOf(f).toMove).toBe("a"); // nothing was played
  });
});

describe("post-fight review", () => {
  it("grades by how much a turn gave away", () => {
    expect(grade(0, false, false)).toBe("best");
    expect(grade(10, false, false)).toBe("inaccuracy");
    expect(grade(50, false, false)).toBe("blunder");
    expect(grade(5, true, false)).toBe("missed_win");
  });

  it("a finished fight is reviewed for each fighter once and cached", async () => {
    const { a, b, id } = await live("rev");
    await svc.submitMove(a, id, "advance");
    await svc.submitMove(b, id, ["advance", "strike"]);
    await finishByKo(h, id, a);
    const f = await fight(id);
    expect(f.status).toBe("finished");
    const r = await getReview(f, a.id);
    expect(r?.side).toBe("a");
    expect(r!.turns.length).toBeGreaterThanOrEqual(1);
    expect(r!.accuracy).toBeGreaterThanOrEqual(0);
    expect(await h.sql(`select user_id from fight_reviews where fight_id = $1`, [id])).toEqual([{ user_id: a.id }]);
    expect((await h.as(b.id).from("fight_reviews").select("*")).data).toEqual([]);
    const outsider = await makeFighter(h, "rev_c");
    expect(await getReview(f, outsider.id)).toBeNull();
  });

  it("a knockout you could have had and didn't is a missed win", () => {
    let b = playTurn({ ...newBoard(100, 100), toMove: "a" }, ["advance"]).after;
    b = { ...b, toMove: "a", turn: 3, a: { ...b.a, pos: 3 }, b: { ...b.b, pos: 4, hp: 6 } };
    const r = reviewTurns([{ turn: 3, mover: "a", before: b, plan: ["block"] }], "a", { a: [], b: [] }, 1);
    expect(r.turns[0].grade).toBe("missed_win");
    expect(r.turns[0].best.some((x) => x === "strike" || x === "heavy")).toBe(true);
  });
});


describe("the daily puzzle", () => {
  it("the same day always gives the same puzzle, and its solution forces a knockout", () => {
    const p = makePuzzle("2026-12-03")!;
    expect(p).not.toBeNull();
    expect(makePuzzle("2026-12-03")).toEqual(p);
    expect(forcesWin(p.board, p.solution)).toBe(true);
  }, 20_000);

  it("solve it in two turns for a streak; a wrong turn resets and counts a try", async () => {
    const me = await makeFighter(h, "puzzler");
    // A fixed day, so the same puzzle every run. On this day the first knockout
    // the engine lists for the second turn is a surge plan (four actions).
    const day = "2026-12-06";
    const p = (await getPuzzle(day))!;
    // A wrong first turn: one that doesn't force it.
    const { turnResults } = await import("@/lib/game/ring");
    const wrong = turnResults(p.board).find((k) => !forcesWin(p.board, k.plan))!.plan;
    expect((await playPuzzle(me, wrong, day)).ok).toBe(false);
    expect((await solveRow(me.id, day))?.attempts).toBe(1);

    const first = await playPuzzle(me, p.solution, day);
    expect(first).toMatchObject({ ok: true, stage: "replied" });
    const row = (await solveRow(me.id, day))!;
    // Now find the knockout from where their reply left us.
    const ko = turnResults(row.progress!.board).find((k) => {
      const t = playTurn(row.progress!.board, k.plan);
      return t.outcome.over && t.outcome.winner === p.side;
    })!.plan;
    expect(ko).toContain("surge");
    expect(await playPuzzle(me, ko, day)).toEqual({ ok: true, stage: "solved" });
    expect((await solveRow(me.id, day))?.solved_at).toBeTruthy();
    expect(await streakOf(me.id, new Date(`${day}T12:00:00Z`))).toBe(1);
    expect((await playPuzzle(me, ko, day)).ok).toBe(false); // once a day
  }, 30_000);

  it("streaks count back from today (or yesterday) over solved days only", async () => {
    const me = await makeFighter(h, "streaky");
    const d = (n: number) => { const x = new Date(); x.setUTCDate(x.getUTCDate() - n); return today(x); };
    for (const [n, solved] of [[1, true], [2, true], [3, false], [4, true]] as const) {
      await h.sql(`insert into puzzle_solves (user_id, day, attempts, solved_at) values ($1, $2, 1, $3)`, [me.id, d(n), solved ? new Date().toISOString() : null]);
    }
    expect(await streakOf(me.id)).toBe(2);
  });
});

describe("the Basement campaign in fights", () => {
  it("harder difficulties open one win at a time, and the championship needs two stars everywhere", async () => {
    const me = await makeFighter(h, "camper");
    expect(((await svc.startPracticeFight(me, "haymaker", "house", 2)) as { error?: string }).error).toMatch(/1 star first/);
    const one = await svc.startPracticeFight(me, "haymaker", "house", 1);
    expect((await fight(one.fightId!)).tier).toBe(1);
    await finishByKo(h, one.fightId!, me);
    const two = await svc.startPracticeFight(me, "haymaker", "house", 2);
    expect(two.ok).toBe(true);
    expect((await fight(two.fightId!)).tier).toBe(2);
    expect(((await svc.startPracticeFight(me, "the_keeper", "house", 4)) as { error?: string }).error).toMatch(/championship opens/);
    expect(((await svc.startPracticeFight(me, "haymaker", "house", 9)) as { ok: boolean }).ok).toBe(true); // nonsense tiers fall back (here: resume)
  });

  it("two stars on every rung opens the title fight against the Keeper, even outside the Hour", async () => {
    const me = await makeFighter(h, "champ");
    const rungs = await h.sql<{ id: string }>(`select id from profiles where is_house and not house_hidden`);
    for (const r of rungs) {
      await h.sql(`insert into fights (challenger_id, opponent_id, mode, status, tier, winner_id, finished_at) values ($1, $2, 'house', 'finished', 2, $1, now())`, [me.id, r.id]);
    }
    const res = await svc.startPracticeFight(me, "the_keeper", "house", 4);
    expect(res.ok).toBe(true);
    expect((await fight(res.fightId!)).tier).toBe(4);
  });
});

describe("mind games fights", () => {
  it("both lock in blind; nothing plays until both are in; then the exchange plays and the initiative swaps", async () => {
    const a = await makeFighter(h, "mg_a");
    const b = await makeFighter(h, "mg_b");
    const c = await svc.createChallenge(a, b.handle, { simultaneous: true });
    await svc.acceptChallenge(b, c.fightId!);
    const id = c.fightId!;
    expect((await fight(id)).simultaneous).toBe(true);
    await closeIn(h, id, { toMove: "a" });
    await setBoard(h, id, (bd) => { bd.turn = 3; });
    await h.sql(`update fights set current_round = 3 where id = $1`, [id]);

    // b locks in first even though a has the initiative.
    expect((await svc.submitMove(b, id, ["strike", "strike"])).ok).toBe(true);
    let f = await fight(id);
    expect(f.current_round).toBe(svc.boardOf(f).turn); // nothing played yet
    expect(await svc.exchangeStatus(f, a.id)).toEqual({ mine: false, theirs: true });
    expect((await h.as(a.id).from("fight_moves").select("beats").eq("fight_id", id)).data).toEqual([]); // b's plan is secret
    expect(((await svc.submitMove(b, id, ["block"])) as { error?: string }).error).toMatch(/already locked in/);

    const before = svc.boardOf(f);
    expect((await svc.submitMove(a, id, ["retreat", "retreat"])).ok).toBe(true);
    f = await fight(id);
    const after = svc.boardOf(f);
    expect(after.turn).toBe(before.turn + 2);
    expect(after.toMove).toBe("b"); // b leads the next exchange
    expect(f.a_hp).toBe(RULES.baseHp); // a stepped out of reach; b's strikes swung at air
    const rows = await h.sql<{ actor: string; tags: { kind: string }[] }>(`select actor, tags from fight_rounds where fight_id = $1 order by round`, [id]);
    expect(rows.slice(-2).every((r) => r.actor === "b" && r.tags.some((t) => t.kind === "whiff"))).toBe(true);
  });

  it("the initiative's plan must work from here; the other side can't claim a forfeit until they've locked in", async () => {
    const a = await makeFighter(h, "mg2_a");
    const b = await makeFighter(h, "mg2_b");
    const c = await svc.createChallenge(a, b.handle, { simultaneous: true });
    await svc.acceptChallenge(b, c.fightId!);
    const id = c.fightId!;
    expect(((await svc.submitMove(a, id, ["strike"])) as { error?: string }).error).toBeTruthy(); // out of reach at the bell
    expect((await svc.claimForfeit(b, id)).ok).toBe(false);
    await svc.submitMove(b, id, ["advance"]);
    await h.sql(`update fights set last_action_at = now() - interval '25 hours' where id = $1`, [id]);
    expect((await svc.claimForfeit(b, id)).ok).toBe(true);
  });
});
