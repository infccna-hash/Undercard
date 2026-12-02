/**
 * Audit: fight settlement and round resolution.
 *
 * Tests named "UC-xx REPRO" PASS WHILE THE DEFECT EXISTS. When a fix lands,
 * each is flipped into the regression test described in the audit report.
 * Tests named "VERIFIED" check controls that already work.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import * as svc from "@/lib/game/fight-service";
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

describe("UC-01 settlement-adjacent RPCs are callable by any signed-in user", () => {
  it("REPRO: an authenticated user calls apply_fight_stats on themselves through the API", async () => {
    const res = await h.as(a.id).rpc("apply_fight_stats", {
      p_user_id: a.id, p_respect_delta: 50000, p_win: 999, p_loss: 0, p_draw: 0, p_bruises_gained: 0,
    });
    expect(res.error).toBeNull();
    const p = await profile(a.id);
    expect(p.respect).toBe(51000);
    expect(p.wins).toBe(999);
  });

  it("REPRO: and can wreck another fighter's stats", async () => {
    const res = await h.as(a.id).rpc("apply_fight_stats", {
      p_user_id: b.id, p_respect_delta: -900, p_win: 0, p_loss: 500, p_draw: 0, p_bruises_gained: 10,
    });
    expect(res.error).toBeNull();
    const p = await profile(b.id);
    expect(p.respect).toBe(100);
    expect(p.bruises).toBe(10);
  });

  it("REPRO: add_respect is equally open", async () => {
    expect((await h.as(a.id).rpc("add_respect", { p_user_id: a.id, p_amount: 10000 })).error).toBeNull();
    expect((await profile(a.id)).respect).toBe(11000);
  });

  it("REPRO: root cause is the explicit default grant, which revoke-from-PUBLIC does not remove", async () => {
    const rows = await h.sql<{ grantee: string }>(
      `select grantee from information_schema.routine_privileges
       where routine_name = 'apply_fight_stats' and privilege_type = 'EXECUTE' order by grantee`,
    );
    expect(rows.map((r) => r.grantee)).toEqual(expect.arrayContaining(["anon", "authenticated"]));
  });
});

describe("UC-02 a failure between the round insert and the fight update deadlocks the fight", () => {
  it("REPRO: fight is stuck forever: no resubmit, no re-resolve, no forfeit", async () => {
    const id = await activeFight(a, b);
    expect((await svc.submitMove(a, id, "strike")).ok).toBe(true);

    // B's submit does: update(last_action_at), insert fight_rounds, update(round advance).
    // Let the first fights update through, fail the second.
    h.faults.push({ table: "fights", op: "update", after: 1 });
    const res = await svc.submitMove(b, id, "heavy");
    expect(res.ok).toBe(true); // the failure is swallowed

    const f = await fight(id);
    const rounds = await h.sql(`select * from fight_rounds where fight_id = $1`, [id]);
    expect(rounds).toHaveLength(3); // turn 1's three beats are "resolved" in the log...
    expect(f.current_round).toBe(1); // ...but the fight never advanced
    expect(rounds.find((r) => r.beat === 1)!.exchange).toBe("a"); // strike beats heavy: the log says B took 12
    expect(rounds.find((r) => r.beat === 1)!.damage_to_b).toBe(12);
    expect(f.b_hp).toBe(100); // but the damage was never applied to the fight

    // Every way out is closed:
    await svc.resolveIfReady(id); // insert hits the PK, returns silently
    expect((await fight(id)).current_round).toBe(1);
    expect((await svc.submitMove(a, id, "block")).ok).toBe(false); // "already locked in"
    await h.sql(`update fights set last_action_at = now() - interval '48 hours' where id = $1`, [id]);
    const f2 = await svc.claimForfeit(a, id);
    expect(f2.ok).toBe(false); // both moved, so forfeit refuses
    expect((await fight(id)).status).toBe("active");
  });
});

describe("UC-03 settlement is not atomic across the two fighters", () => {
  async function finalRound() {
    const id = await activeFight(a, b);
    await h.sql(`update fights set b_hp = 5 where id = $1`, [id]); // next clean hit is a knockout
    return id;
  }

  it("REPRO: if the second stats write fails, the loser is never charged and nothing retries", async () => {
    const id = await finalRound();
    h.faults.push({ table: "apply_fight_stats", op: "rpc", after: 1 });
    await svc.submitMove(a, id, "heavy");
    const res = await svc.submitMove(b, id, "block"); // heavy beats block → KO
    expect(res.ok).toBe(true); // failure swallowed

    const f = await fight(id);
    expect(f.status).toBe("finished");
    expect(f.winner_id).toBe(a.id);
    const pa = await profile(a.id);
    const pb = await profile(b.id);
    expect(pa.wins).toBe(1);
    expect(pa.respect).toBe(1000 + f.respect_delta_a!);
    expect(pb.losses).toBe(0); // never recorded
    expect(pb.respect).toBe(1000); // never charged
    // Respect is no longer conserved: the system minted points.
    expect(pa.respect + pb.respect).toBe(2000 + f.respect_delta_a!);

    await svc.resolveIfReady(id); // no repair path
    expect((await profile(b.id)).losses).toBe(0);
  });

  it("REPRO: if the first stats write fails, neither fighter is credited, but the fight shows a result", async () => {
    const id = await finalRound();
    h.faults.push({ table: "apply_fight_stats", op: "rpc" });
    h.faults.push({ table: "apply_fight_stats", op: "rpc" });
    await svc.submitMove(a, id, "heavy");
    await svc.submitMove(b, id, "block");
    const f = await fight(id);
    expect(f.status).toBe("finished");
    expect(f.respect_delta_a).toBeGreaterThan(0); // displayed on the fight page
    expect((await profile(a.id)).respect).toBe(1000); // but never applied
  });
});

describe("VERIFIED idempotent settlement under concurrency", () => {
  it("simultaneous final moves plus repeated resolve calls settle exactly once", async () => {
    for (let trial = 0; trial < 5; trial++) {
      h = await createHarness();
      globalThis.__harness = h;
      a = await makeFighter(h, `ida${trial}`);
      b = await makeFighter(h, `idb${trial}`);
      const id = await activeFight(a, b);
      await h.sql(`update fights set b_hp = 5 where id = $1`, [id]);
      await Promise.all([
        svc.submitMove(a, id, "heavy"),
        svc.submitMove(b, id, "block"),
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
});

describe("UC-04 forfeit and a late move can both 'win' the race", () => {
  it("REPRO: forced interleaving: forfeit finishes the fight after the late round was logged", async () => {
    const id = await activeFight(a, b);
    await svc.submitMove(a, id, "strike");
    await h.sql(`update fights set last_action_at = now() - interval '25 hours' where id = $1`, [id]);

    // 1. A's claimForfeit reads the round's moves (only A's is there).
    // 2. Right then, B locks in; B's request resolves and logs the round,
    //    but is paused just before it advances the fight.
    // 3. A's forfeit flips the fight to finished. 4. B's advance finds nothing to update.
    let releaseB!: () => void;
    const bPaused = new Promise<void>((r) => (releaseB = r));
    let bAtAdvance!: () => void;
    const bReachedAdvance = new Promise<void>((r) => (bAtAdvance = r));
    let bDone!: Promise<unknown>;

    h.hooks.push({
      table: "fight_moves", op: "select", when: "after", skip: 0,
      fn: async () => {
        // the first fight_moves select from here on is claimForfeit's check
        h.hooks.push({
          table: "fights", op: "update", when: "before", skip: 1, // skip B's last_action_at update
          fn: async () => { bAtAdvance(); await bPaused; },
        });
        bDone = svc.submitMove(b, id, "block");
        await bReachedAdvance;
      },
    });
    const forfeit = await svc.claimForfeit(a, id);
    releaseB();
    await bDone;

    expect(forfeit.ok).toBe(true);
    const f = await fight(id);
    const rounds = await h.sql(`select * from fight_rounds where fight_id = $1`, [id]);
    expect(f.status).toBe("finished");
    expect(f.end_reason).toBe("forfeit");
    expect(rounds).toHaveLength(3); // B "answered", and the log shows a turn the result ignores
  });
});

describe("VERIFIED server-side move validation", () => {
  it("rejects unaffordable moves, outsiders and invalid moves", async () => {
    const id = await activeFight(a, b);
    const c = await makeFighter(h, "charlie");
    await h.sql(`update fights set a_stamina = 10 where id = $1`, [id]);
    expect((await svc.submitMove(a, id, "heavy")).ok).toBe(false);
    expect((await svc.submitMove(c, id, "strike")).ok).toBe(false);
    expect((await svc.submitMove(a, id, "uppercut")).ok).toBe(false);
    expect((await svc.acceptChallenge(c, id)).ok).toBe(false);
  });
});
