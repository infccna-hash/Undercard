/**
 * The Stairwell: turns frozen from real fights, answered and graded.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import { playOutAs } from "@/test/ring-helpers";
import * as svc from "@/lib/game/fight-service";
import { answerMark, answersFor, myTurns, postMark, type Mark } from "@/lib/game/stairwell";
import { CARVE_AT, gradePlan, isFaded, turnSnapshots, type RoundBeat } from "@/lib/game/stairwell-rules";
import { fightEdges } from "@/lib/game/board";
import { playTurn } from "@/lib/game/ring";
import { bestPlan } from "@/lib/game/ring-ai";
import type { Profile } from "@/lib/types";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});

/** A finished Basement fight against Coin Flip (who never sets traps, so every turn replays exactly). */
async function foughtOne(handle: string) {
  const me = await makeFighter(h, handle);
  const start = await svc.startPracticeFight(me, "coin_flip", "house");
  const f = await playOutAs(h, start.fightId!, me);
  expect(f.status).toBe("finished");
  return { me, fight: f };
}

describe("frozen turns", () => {
  it("every turn's board replays into the next one", async () => {
    const { fight } = await foughtOne("replayer");
    const rounds = await h.sql<RoundBeat>(`select round, turn, actor, move_a, move_b, board from fight_rounds where fight_id = $1 order by round`, [fight.id]);
    const snaps = turnSnapshots({ a: fight.a_max_hp!, b: fight.b_max_hp! }, rounds);
    expect(snaps.length).toBeGreaterThan(2);
    expect(snaps[0]).toMatchObject({ turn: 1, side: "a" });
    const edges = fightEdges(fight);
    for (let i = 0; i + 1 < snaps.length; i++) {
      const s = snaps[i];
      expect(snaps[i + 1].side).not.toBe(s.side);
      const t = playTurn(s.board, s.played, edges[s.side], edges[s.side === "a" ? "b" : "a"]);
      expect([t.after.a.hp, t.after.b.hp]).toEqual([snaps[i + 1].board.a.hp, snaps[i + 1].board.b.hp]);
    }
  });

  it("only your own turns of your own finished fights", async () => {
    const { me, fight } = await foughtOne("owner");
    const other = await makeFighter(h, "nosy");
    const mine = await myTurns(me.id, fight.id);
    expect(mine?.turns.every((t) => t.side === "a")).toBe(true);
    expect(await myTurns(other.id, fight.id)).toBeNull();
  });

  it("the engine's best plan grades as the best line", async () => {
    const { fight } = await foughtOne("grader");
    const rounds = await h.sql<RoundBeat>(`select round, turn, actor, move_a, move_b, board from fight_rounds where fight_id = $1 order by round`, [fight.id]);
    const snap = turnSnapshots({ a: fight.a_max_hp!, b: fight.b_max_hp! }, rounds)[2];
    const edges = fightEdges(fight);
    const best = bestPlan(snap.board, 2, edges).plan;
    expect(gradePlan(snap.board, best, edges)?.grade).toBe("best");
    expect(gradePlan(snap.board, ["surge", "surge", "surge", "surge"], edges)).toBeNull();
  });
});

describe("marks", () => {
  async function marked(handle: string) {
    const { me, fight } = await foughtOne(handle);
    const turn = (await myTurns(me.id, fight.id))!.turns[1].turn;
    const res = await postMark(me, fight.id, turn, "what_now");
    expect(res.ok).toBe(true);
    const [mark] = await h.sql<Mark>(`select * from marks where id = $1`, [(res as { id: string }).id]);
    return { me, fight, mark };
  }

  it("leaving a mark: own turn, fixed line, once", async () => {
    const { me, fight, mark } = await marked("poster");
    expect(mark).toMatchObject({ author_id: me.id, fight_id: fight.id, caption: "what_now", side: "a" });
    expect((await postMark(me, fight.id, mark.turn, "what_now")).ok).toBe(false); // already on the wall
    expect((await postMark(me, fight.id, mark.turn + 2, "anything goes")).ok).toBe(false); // not a fixed line
    expect((await postMark(me, fight.id, mark.turn + 1, "what_now")).ok).toBe(false); // Coin Flip's turn, not mine
    const stranger = await makeFighter(h, "stranger");
    expect((await postMark(stranger, fight.id, mark.turn, "what_now")).ok).toBe(false);
  });

  it("answers: one each, never the author's, graded", async () => {
    const { me, mark } = await marked("asker");
    const you = await makeFighter(h, "answerer");
    expect((await answerMark(me, mark.id, mark.played)).ok).toBe(false);
    const res = await answerMark(you, mark.id, mark.played);
    expect(res.ok).toBe(true);
    expect((await answerMark(you, mark.id, mark.played)).ok).toBe(false);
    expect((await answerMark(you, mark.id, ["nonsense"])).ok).toBe(false);
  });

  it("five seasoned answers carve a mark; fresh accounts don't count", async () => {
    const { mark } = await marked("carver");
    for (let i = 0; i < CARVE_AT; i++) await answerMark(await makeFighter(h, `rookie_${i}`), mark.id, mark.played);
    expect((await h.sql<Mark>(`select * from marks where id = $1`, [mark.id]))[0].carved_at).toBeNull();
    for (let i = 0; i < CARVE_AT; i++) {
      const vet = (await makeFighter(h, `vet_${i}`, { wins: 2, losses: 1 })) as Profile;
      expect((await answerMark(vet, mark.id, mark.played)).ok).toBe(true);
    }
    const after = (await h.sql<Mark>(`select * from marks where id = $1`, [mark.id]))[0];
    expect(after.carved_at).not.toBeNull();
    expect(isFaded({ created_at: "2000-01-01T00:00:00Z", carved_at: after.carved_at })).toBe(false);
    expect(isFaded({ created_at: "2000-01-01T00:00:00Z", carved_at: null })).toBe(true);
  });

  it("signed-in players can read the wall but not write it", async () => {
    const { me, mark } = await marked("reader");
    expect((await h.as(me.id).from("marks").select("id")).data).toHaveLength(1);
    const res = await h.as(me.id).from("marks").update({ carved_at: new Date().toISOString() }).eq("id", mark.id);
    const [row] = await h.sql<Mark>(`select * from marks where id = $1`, [mark.id]);
    expect(res.error !== null || row.carved_at === null).toBe(true);
    expect(row.carved_at).toBeNull();
  });

  it("other fighters' answers stay hidden until you answer, in the database too", async () => {
    const { me, mark } = await marked("hider");
    const vet = (await makeFighter(h, "early_vet", { wins: 2, losses: 1 })) as Profile;
    const late = (await makeFighter(h, "late_vet", { wins: 2, losses: 1 })) as Profile;
    expect((await answerMark(vet, mark.id, mark.played)).ok).toBe(true);
    const read = async (uid: string) => (await h.as(uid).from("mark_answers").select("fighter_id, plan").eq("mark_id", mark.id)).data ?? [];
    expect(await read(late.id)).toHaveLength(0);
    expect(await read(me.id)).toHaveLength(1);
    expect(await read(vet.id)).toHaveLength(1);
    const authors = new Map([[mark.id, mark.author_id]]);
    const before = await answersFor([mark.id], late, authors);
    expect(before).toHaveLength(1);
    expect(before[0].plan).toEqual([]);
    expect(before[0].grade).toBeTruthy();
    expect((await answerMark(late, mark.id, mark.played)).ok).toBe(true);
    expect(await read(late.id)).toHaveLength(2);
    expect((await answersFor([mark.id], late, authors)).every((a) => a.plan.length > 0)).toBe(true);
  });
});

