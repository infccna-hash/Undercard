/**
 * Combos through the real fight service.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import * as svc from "@/lib/game/fight-service";
import type { Fight } from "@/lib/types";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});
const fight = async (id: string) => (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];

describe("combos in fights", () => {
  it("a turn plays three beats, logged with turn and beat", async () => {
    const a = await makeFighter(h, "combo_a");
    const b = await makeFighter(h, "combo_b");
    const c = await svc.createChallenge(a, b.handle);
    await svc.acceptChallenge(b, c.fightId!);
    expect((await svc.submitMove(a, c.fightId!, ["strike", "strike", "strike"])).ok).toBe(true);
    expect((await svc.submitMove(b, c.fightId!, ["grapple", "grapple", "grapple"])).ok).toBe(true);
    const rounds = await h.sql<{ round: number; turn: number; beat: number; damage_to_b: number; tags: { kind: string }[] }>(
      `select * from fight_rounds where fight_id = $1 order by round`, [c.fightId]);
    expect(rounds.map((r) => [r.round, r.turn, r.beat])).toEqual([[1, 1, 1], [2, 1, 2], [3, 1, 3]]);
    expect(rounds.map((r) => r.damage_to_b)).toEqual([12, 15, 18]);
    expect(rounds[2].tags.some((t) => t.kind === "flow")).toBe(true);
    const f = await fight(c.fightId!);
    expect(f.current_round).toBe(2);
    expect(f.b_hp).toBe(100 - 45);
  });

  it("rejects malformed combos and combos you can't open", async () => {
    const a = await makeFighter(h, "bad_a");
    const b = await makeFighter(h, "bad_b");
    const c = await svc.createChallenge(a, b.handle);
    await svc.acceptChallenge(b, c.fightId!);
    expect((await svc.submitMove(a, c.fightId!, ["strike", "strike"])).ok).toBe(false);
    expect((await svc.submitMove(a, c.fightId!, ["strike", "kick", "strike"])).ok).toBe(false);
    await h.sql(`update fights set a_stamina = 10 where id = $1`, [c.fightId]);
    expect((await svc.submitMove(a, c.fightId!, ["heavy", "strike", "strike"])).ok).toBe(false);
    expect((await svc.submitMove(a, c.fightId!, ["strike", "heavy", "heavy"])).ok).toBe(true); // overspending later is allowed
  });

  it("a counter earned on the last beat is stored and spent next turn", async () => {
    const a = await makeFighter(h, "ctr_a");
    const b = await makeFighter(h, "ctr_b");
    const c = await svc.createChallenge(a, b.handle);
    await svc.acceptChallenge(b, c.fightId!);
    await svc.submitMove(a, c.fightId!, ["feint", "feint", "strike"]);
    await svc.submitMove(b, c.fightId!, ["feint", "feint", "block"]);
    expect((await fight(c.fightId!)).b_counter).toBe(true);
    await svc.submitMove(a, c.fightId!, ["grapple", "block", "block"]);
    await svc.submitMove(b, c.fightId!, ["strike", "block", "block"]);
    const [beat4] = await h.sql<{ damage_to_a: number; tags: { kind: string }[] }>(
      `select * from fight_rounds where fight_id = $1 and round = 4`, [c.fightId]);
    expect(beat4.damage_to_a).toBe(18);
    expect(beat4.tags.some((t) => t.kind === "counter")).toBe(true);
    expect((await fight(c.fightId!)).b_counter).toBe(false);
  });

  it("landing a named combo records a secret discovery only its owner can see", async () => {
    const a = await makeFighter(h, "disc_a");
    const b = await makeFighter(h, "disc_b");
    const c = await svc.createChallenge(a, b.handle);
    await svc.acceptChallenge(b, c.fightId!);
    await svc.submitMove(a, c.fightId!, ["strike", "strike", "heavy"]);
    await svc.submitMove(b, c.fightId!, ["grapple", "heavy", "block"]);
    expect(await h.sql(`select combo from combo_discoveries where user_id = $1`, [a.id])).toEqual([{ combo: "one_two_bomb" }]);
    expect((await h.as(a.id).from("combo_discoveries").select("*")).data).toHaveLength(1);
    expect((await h.as(b.id).from("combo_discoveries").select("*")).data).toEqual([]);
  });

  it("house fighters answer with a full combo and the fight ends within five turns", async () => {
    const me = await makeFighter(h, "practice_combo");
    const s = await svc.startPracticeFight(me, "haymaker", "house");
    for (let turn = 0; turn < 5; turn++) {
      const f = await fight(s.fightId!);
      if (f.status !== "active") break;
      expect((await svc.submitMove(me, s.fightId!, ["feint", "strike", "feint"])).ok).toBe(true);
    }
    const f = await fight(s.fightId!);
    expect(f.status).toBe("finished");
    const moves = await h.sql<{ beats: string[] }>(`select beats from fight_moves where fight_id = $1 and fighter_id <> $2`, [s.fightId, me.id]);
    expect(moves.every((m) => m.beats.length === 3)).toBe(true);
  });
});
