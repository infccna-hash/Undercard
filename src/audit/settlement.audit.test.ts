/**
 * Audit: fight settlement and round resolution.
 *
 * Tests named "UC-xx REPRO" PASS WHILE THE DEFECT EXISTS. When a fix lands,
 * each is flipped into the regression test described in the audit report
 * ("FIXED" / "REGRESSION"). UC-01 to UC-04 are fixed.
 * Tests named "VERIFIED" check controls that already work.
 */
import { RULES } from "@/lib/game/engine";
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import * as svc from "@/lib/game/fight-service";
import { closeIn } from "@/test/ring-helpers";
import type { Fight, Profile } from "@/lib/types";

let h: Harness;
let a: Profile;
let b: Profile;

async function activeFight(x: Profile, y: Profile) {
  const c = await svc.createChallenge(x, y.handle);
  expect(c.ok).toBe(true);
  expect((await svc.acceptChallenge(y, c.fightId!)).ok).toBe(true);
  return c.fightId!;
}
const fight = async (id: string) => (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];
const profile = async (id: string) => (await h.sql<Profile>(`select * from profiles where id = $1`, [id]))[0];

beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
  a = await makeFighter(h, "alpha");
  b = await makeFighter(h, "bravo");
});

describe("UC-01 FIXED: internal stat functions are locked to the service role", () => {
  it("REGRESSION: a signed-in user can't call apply_fight_stats on themselves", async () => {
    const res = await h.as(a.id).rpc("apply_fight_stats", {
      p_user_id: a.id, p_respect_delta: 50000, p_win: 999, p_loss: 0, p_draw: 0, p_bruises_gained: 0,
    });
    expect(res.error).not.toBeNull();
    const p = await profile(a.id);
    expect(p.respect).toBe(1000);
    expect(p.wins).toBe(0);
  });

  it("REGRESSION: or on anyone else, or through add_respect, apply_ghost_stats or settle_turn", async () => {
    expect((await h.as(a.id).rpc("apply_fight_stats", {
      p_user_id: b.id, p_respect_delta: -900, p_win: 0, p_loss: 500, p_draw: 0, p_bruises_gained: 10,
    })).error).not.toBeNull();
    expect((await h.as(a.id).rpc("add_respect", { p_user_id: a.id, p_amount: 10000 })).error).not.toBeNull();
    expect((await h.as(a.id).rpc("apply_ghost_stats", { p_user_id: a.id, p_respect_delta: 1, p_win: 1, p_loss: 0 })).error).not.toBeNull();
    expect((await h.as(a.id).rpc("settle_turn", { p: { fight_id: a.id, expected_round: 1 } })).error).not.toBeNull();
    expect((await profile(b.id)).respect).toBe(1000);
    expect((await profile(a.id)).respect).toBe(1000);
  });

  it("REGRESSION: no EXECUTE grant to anon or authenticated on any internal function", async () => {
    const rows = await h.sql<{ routine_name: string; grantee: string }>(
      `select routine_name, grantee from information_schema.routine_privileges
       where routine_name in ('apply_fight_stats', 'add_respect', 'apply_ghost_stats', 'settle_turn')
         and privilege_type = 'EXECUTE' and grantee in ('anon', 'authenticated', 'PUBLIC')`,
    );
    expect(rows).toEqual([]);
  });
});

describe("UC-02 FIXED: a failed turn changes nothing and can be played again", () => {
  it("REGRESSION: a database failure while settling leaves the fight untouched, and the turn resolves on retry", async () => {
    const id = await activeFight(a, b);
    await closeIn(h, id, { toMove: "a" });

    h.faults.push({ table: "settle_turn", op: "rpc" });
    expect((await svc.submitMove(a, id, "strike")).ok).toBe(true);

    let f = await fight(id);
    expect(await h.sql(`select * from fight_rounds where fight_id = $1`, [id])).toHaveLength(0);
    expect(f.current_round).toBe(1);
    expect(f.b_hp).toBe(RULES.baseHp);

    // Nothing is stuck: the move is still recorded, so the turn simply plays.
    await svc.resolveIfReady(id);
    f = await fight(id);
    const rounds = await h.sql<{ b_hp: number }>(`select * from fight_rounds where fight_id = $1 order by round`, [id]);
    expect(rounds).toHaveLength(1);
    expect(f.current_round).toBe(2);
    expect(f.b_hp).toBe(rounds[0].b_hp); // the log and the fight agree
    expect(svc.boardOf(f).b.hp).toBe(f.b_hp); // and so does the board
  });
});

describe("UC-03 FIXED: settlement is all or nothing across both fighters", () => {
  async function finalRound() {
    const id = await activeFight(a, b);
    await closeIn(h, id, { toMove: "a", b: { hp: 5 } }); // the next clean hit is a knockout
    return id;
  }

  it("REGRESSION: if the loser's stats can't be written, nobody's are, the fight stays live, and a retry settles both", async () => {
    const id = await finalRound();
    // Make the second stats write fail inside the transaction.
    await h.sql(`alter table profiles add constraint audit_fail check (handle <> 'bravo' or losses = 0)`);
    expect((await svc.submitMove(a, id, "strike")).ok).toBe(true);

    let f = await fight(id);
    expect(f.status).toBe("active");
    expect((await profile(a.id)).wins).toBe(0);
    expect((await profile(a.id)).respect).toBe(1000);
    expect(await h.sql(`select * from fight_rounds where fight_id = $1`, [id])).toHaveLength(0);

    await h.sql(`alter table profiles drop constraint audit_fail`);
    await svc.resolveIfReady(id);
    f = await fight(id);
    const pa = await profile(a.id);
    const pb = await profile(b.id);
    expect(f.status).toBe("finished");
    expect(pa.wins).toBe(1);
    expect(pb.losses).toBe(1);
    expect(pa.respect + pb.respect).toBe(2000 + f.respect_delta_a! + f.respect_delta_b!); // conserved
  });

  it("REGRESSION: a result shown on the fight page has always been applied", async () => {
    const id = await finalRound();
    h.faults.push({ table: "settle_turn", op: "rpc" });
    await svc.submitMove(a, id, "strike");
    let f = await fight(id);
    expect(f.status).toBe("active");
    expect(f.respect_delta_a).toBeNull();
    await svc.resolveIfReady(id);
    f = await fight(id);
    expect((await profile(a.id)).respect).toBe(1000 + f.respect_delta_a!);
  });

  it("REGRESSION: every finished fight leaves exactly one fight_finished event in the outbox", async () => {
    const id = await finalRound();
    await svc.submitMove(a, id, "strike");
    await svc.resolveIfReady(id);
    const evs = await h.sql<{ processed_at: string | null }>(`select * from events where fight_id = $1 and kind = 'fight_finished'`, [id]);
    expect(evs).toHaveLength(1);
    expect(evs[0].processed_at).not.toBeNull();
  });
});

describe("VERIFIED idempotent settlement under concurrency", () => {
  it("a final move plus repeated resolve calls settle exactly once", async () => {
    for (let trial = 0; trial < 5; trial++) {
      h = await createHarness();
      globalThis.__harness = h;
      a = await makeFighter(h, `ida${trial}`);
      b = await makeFighter(h, `idb${trial}`);
      const id = await activeFight(a, b);
      await closeIn(h, id, { toMove: "a", b: { hp: 5 } });
      await Promise.all([
        svc.submitMove(a, id, "strike"),
        svc.submitMove(a, id, "strike"),
        svc.resolveIfReady(id),
        svc.resolveIfReady(id),
        svc.resolveIfReady(id),
      ]);
      await Promise.all([svc.resolveIfReady(id), svc.resolveIfReady(id)]);
      const pa = await profile(a.id);
      const pb = await profile(b.id);
      const f = await fight(id);
      expect(f.status).toBe("finished");
      expect(pa.wins + pb.wins).toBe(1);
      expect(pa.losses + pb.losses).toBe(1);
      expect(pa.respect + pb.respect).toBe(2000 + f.respect_delta_a! + f.respect_delta_b!);
      expect(await h.sql(`select 1 from fight_rounds where fight_id = $1`, [id])).toHaveLength(1);
    }
  });

  it("a turn can't be played twice: the second identical move is refused", async () => {
    const id = await activeFight(a, b);
    expect((await svc.submitMove(a, id, "advance")).ok).toBe(true);
    expect((await svc.submitMove(a, id, "advance")).ok).toBe(false); // it's B's move now
    expect(await h.sql(`select 1 from fight_rounds where fight_id = $1`, [id])).toHaveLength(1);
  });
});

describe("UC-04 FIXED: forfeit and a late move can't both win", () => {
  it("REGRESSION: if the late turn lands first, the forfeit is refused and nothing is orphaned", async () => {
    const id = await activeFight(a, b);
    await svc.submitMove(a, id, "advance");
    await h.sql(`update fights set last_action_at = now() - interval '25 hours' where id = $1`, [id]);

    // claimForfeit checks whose move it is, then B's whole turn lands before the forfeit writes.
    h.hooks.push({
      table: "profiles", op: "select", when: "after", skip: 0,
      fn: async () => { await svc.submitMove(b, id, ["advance", "block"]); },
    });
    const forfeit = await svc.claimForfeit(a, id);

    expect(forfeit.ok).toBe(false);
    const f = await fight(id);
    const rounds = await h.sql(`select * from fight_rounds where fight_id = $1`, [id]);
    expect(f.status).toBe("active");
    expect(f.current_round).toBe(3);
    expect(rounds).toHaveLength(3); // A's step, then B's two actions: the turn B made is the one that counts
  });

  it("REGRESSION: if the forfeit lands first, the late turn is refused and leaves nothing behind", async () => {
    const id = await activeFight(a, b);
    await svc.submitMove(a, id, "advance");
    await h.sql(`update fights set last_action_at = now() - interval '25 hours' where id = $1`, [id]);
    expect((await svc.claimForfeit(a, id)).ok).toBe(true);
    expect((await svc.submitMove(b, id, "block")).ok).toBe(false);
    await svc.resolveIfReady(id);
    expect(await h.sql(`select * from fight_rounds where fight_id = $1`, [id])).toHaveLength(1); // only A's step
    expect((await fight(id)).end_reason).toBe("forfeit");
  });

  it("you can't claim a forfeit while it's your own move", async () => {
    const id = await activeFight(a, b);
    await h.sql(`update fights set last_action_at = now() - interval '25 hours' where id = $1`, [id]);
    expect((await svc.claimForfeit(a, id)).ok).toBe(false);
    expect((await svc.claimForfeit(b, id)).ok).toBe(true);
  });
});

describe("VERIFIED server-side move validation", () => {
  it("rejects moves out of turn, out of reach, unaffordable, by outsiders, and made-up ones", async () => {
    const id = await activeFight(a, b);
    const c = await makeFighter(h, "charlie");
    expect(((await svc.submitMove(b, id, "advance")) as { error?: string }).error).toMatch(/not your move/);
    expect(((await svc.submitMove(a, id, "heavy")) as { error?: string }).error).toMatch(/out of reach/);
    expect((await svc.submitMove(a, id, ["advance", "advance"])).ok).toBe(false); // the opener gets one action
    await closeIn(h, id, { toMove: "a", a: { stamina: 1 } });
    expect(((await svc.submitMove(a, id, "strike")) as { error?: string }).error).toMatch(/stamina/);
    expect((await svc.submitMove(c, id, "strike")).ok).toBe(false);
    expect((await svc.submitMove(a, id, "uppercut")).ok).toBe(false);
    expect((await svc.submitMove(a, id, ["block", "strike"])).ok).toBe(false);
    expect((await svc.acceptChallenge(c, id)).ok).toBe(false);
  });
});
