/**
 * Audit: abuse, farming, challenge lifecycle, chapter consistency, bruise healing.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import { RedirectSignal } from "@/test/setup";
import * as svc from "@/lib/game/fight-service";
import type { Fight } from "@/lib/types";
import { choosePlan } from "@/lib/game/ring-ai";
import type { Profile } from "@/lib/types";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
  globalThis.__viewer = null;
});

const profile = async (id: string) => (await h.sql<Profile>(`select * from profiles where id = $1`, [id]))[0];
const asViewer = (p: Profile) => { globalThis.__viewer = p; };
async function run<T>(p: Promise<T>) {
  try { return await p; } catch (e) { if (e instanceof RedirectSignal) return { redirected: e.to } as never; throw e; }
}

/** Plays a whole thrown fight: `winner` plays properly, `loser` just stands there breathing. Returns turns played. */
async function thrownFight(winner: Profile, loser: Profile) {
  const c = await svc.createChallenge(winner, loser.handle);
  if (!c.ok) throw new Error(c.error);
  await svc.acceptChallenge(loser, c.fightId!);
  let turns = 0;
  for (;;) {
    const f = (await h.sql<Fight>(`select * from fights where id = $1`, [c.fightId]))[0];
    if (f.status !== "active") return turns;
    const board = svc.boardOf(f);
    const winnerUp = board.toMove === "a";
    const plan = winnerUp ? choosePlan(board, { depth: 1, noise: 0 }) : ["rest"];
    const res = await svc.submitMove(winnerUp ? winner : loser, c.fightId!, plan);
    if (!res.ok) throw new Error(res.error);
    turns++;
  }
}

describe("UC-07 respect farming", () => {
  it("REGRESSION: an established account beating fresh alts only takes a quarter of the respect", async () => {
    const main = await makeFighter(h, "farmer");
    await h.sql(`update profiles set created_at = now() - interval '60 days', wins = 10 where id = $1`, [main.id]);
    const curve: number[] = [];
    for (let i = 0; i < 25; i++) {
      await h.sql(`delete from rate_limits`); // isolate the farming rule from the challenge rate limit
      const alt = await makeFighter(h, `alt_${i}`);
      const rounds = await thrownFight(main, alt);
      expect(rounds).toBeLessThanOrEqual(20); // under a dozen clicks for the farmer
      curve.push((await profile(main.id)).respect);
    }
    expect(curve.at(-1)).toBeLessThan(1110); // was over 1250 before the fix
    expect((await profile(main.id)).wins).toBe(35); // the record still counts
  });

  it("REGRESSION: the same pair only moves respect three times a day", async () => {
    const main = await makeFighter(h, "farmer2");
    const alt = await makeFighter(h, "feeder");
    for (let i = 0; i < 10; i++) await thrownFight(main, alt);
    const p = await profile(main.id);
    expect(p.wins).toBe(10);
    expect(p.respect).toBeLessThan(1060); // three rated wins, then nothing (was over 1100)
  });

  it("REPRO: a forfeit pays exactly like a fought win, so the feeder never has to play", async () => {
    const main = await makeFighter(h, "farmer3");
    const alt = await makeFighter(h, "ghost");
    const c = await svc.createChallenge(main, alt.handle);
    await svc.acceptChallenge(alt, c.fightId!);
    await svc.submitMove(main, c.fightId!, "block");
    await h.sql(`update fights set last_action_at = now() - interval '25 hours' where id = $1`, [c.fightId]);
    // it's the feeder's move and they never make it
    expect((await svc.claimForfeit(main, c.fightId!)).ok).toBe(true);
    expect((await profile(main.id)).respect).toBe(1016);
  });
});

/** The limits use fixed hourly windows: don't let a test straddle the top of the hour and see the count reset. */
async function clearOfHourEdge() {
  const left = 3_600_000 - (Date.now() % 3_600_000);
  if (left < 60_000) await new Promise((r) => setTimeout(r, left + 1000));
}

describe("UC-08 FIXED: rate limits on challenges and invite-code guessing", () => {
  it("REGRESSION: a burst of 150 challenges stops at the hourly limit", async () => {
    await clearOfHourEdge();
    const spammer = await makeFighter(h, "spammer");
    const targets = await Promise.all(Array.from({ length: 150 }, (_, i) => makeFighter(h, `target_${i}`)));
    let ok = 0;
    for (const t of targets) if ((await svc.createChallenge(spammer, t.handle)).ok) ok++;
    expect(ok).toBe(20);
  }, 150_000);

  it("REGRESSION: invite-code guessing is cut off after ten tries an hour", async () => {
    const { joinChapter } = await import("@/app/actions/chapters");
    await clearOfHourEdge();
    const guesser = await makeFighter(h, "guesser");
    asViewer(guesser);
    let answered = 0;
    for (let i = 0; i < 300; i++) {
      const form = new FormData();
      form.set("code", i.toString(16).padStart(10, "0"));
      const res = await run(joinChapter(null, form));
      if (res && "error" in res && /doesn't open any door/.test(res.error!)) answered++;
    }
    expect(answered).toBe(10);
  }, 150_000);
});

describe("UC-09 challenge lifecycle", () => {
  it("REGRESSION: a 90-day-old challenge can no longer be accepted", async () => {
    const x = await makeFighter(h, "oldx");
    const y = await makeFighter(h, "oldy");
    const c = await svc.createChallenge(x, y.handle);
    await h.sql(`update fights set created_at = now() - interval '90 days', last_action_at = now() - interval '90 days' where id = $1`, [c.fightId]);
    expect((await svc.acceptChallenge(y, c.fightId!)).ok).toBe(false);
  });

  it("REGRESSION: re-challenging after every decline stops at the hourly limit, and a block ends it", async () => {
    const pest = await makeFighter(h, "pest");
    const victim = await makeFighter(h, "victim");
    let sent = 0;
    for (let i = 0; i < 50; i++) {
      const c = await svc.createChallenge(pest, victim.handle);
      if (!c.ok) break;
      sent++;
      expect((await svc.closeChallenge(victim, c.fightId!, "declined")).ok).toBe(true);
    }
    expect(sent).toBe(20);
    await h.sql(`delete from rate_limits`);
    const { block } = await import("@/lib/game/safety");
    await block(victim, pest.id);
    expect((await svc.createChallenge(pest, victim.handle)).ok).toBe(false);
  });

  it("REPRO: no cap on a player's incoming pending challenges", async () => {
    const victim = await makeFighter(h, "popular");
    for (let i = 0; i < 120; i++) {
      const s = await makeFighter(h, `sender_${i}`);
      expect((await svc.createChallenge(s, victim.handle)).ok).toBe(true);
    }
    const [{ n }] = await h.sql<{ n: number }>(
      `select count(*)::int as n from fights where opponent_id = $1 and status = 'pending'`, [victim.id]);
    expect(n).toBe(120);
  });
});

describe("UC-10 chapter writes can leave a chapter permanently broken", () => {
  it("REPRO: if the invite insert fails, the chapter exists with no invite code and no way to make one", async () => {
    const { createChapter, rotateInvite } = await import("@/app/actions/chapters");
    const leader = await makeFighter(h, "leader");
    asViewer(leader);
    h.faults.push({ table: "chapter_invites", op: "insert" });
    const form = new FormData();
    form.set("name", "Night Shift");
    const res = await run(createChapter(null, form));
    expect(res).toMatchObject({ redirected: "/chapters/night-shift" }); // reported as success
    await run(rotateInvite());
    const invites = await h.sql(`select * from chapter_invites`);
    expect(invites).toHaveLength(0); // rotateInvite updates a row that doesn't exist
  });

  it("REPRO: if the leader's hand-over fails midway, the chapter is left with no leader", async () => {
    const { leaveChapter, updateChapter } = await import("@/app/actions/chapters");
    const leader = await makeFighter(h, "boss");
    const member = await makeFighter(h, "member");
    const cid = "22222222-2222-4222-8222-222222222222";
    await h.sql(`insert into chapters (id, name, slug, leader_id) values ($1,'Crew','crew',$2)`, [cid, leader.id]);
    await h.sql(`insert into chapter_members (chapter_id, user_id, role, joined_at) values ($1,$2,'leader', now() - interval '2 days'), ($1,$3,'member', now() - interval '1 day')`, [cid, leader.id, member.id]);
    await h.sql(`insert into chapter_invites (chapter_id, code) values ($1,'abc')`, [cid]);

    asViewer(leader);
    h.faults.push({ table: "chapter_members", op: "update" }); // promotion fails
    await run(leaveChapter());

    const roles = await h.sql(`select user_id, role from chapter_members where chapter_id = $1`, [cid]);
    expect(roles).toEqual([{ user_id: member.id, role: "member" }]);
    asViewer(member);
    const form = new FormData();
    form.set("motto", "x");
    expect(await run(updateChapter(null, form))).toMatchObject({ error: /Only the chapter leader/ });
  });
});

describe("UC-11 FIXED: bruise healing progress survives a fight", () => {
  it("REGRESSION: 7h59m of healing progress is kept when stats are applied", async () => {
    const p = await makeFighter(h, "bruised");
    await h.sql(`update profiles set bruises = 3, bruises_at = now() - interval '15 hours 59 minutes' where id = $1`, [p.id]);
    await h.sql(`select apply_fight_stats($1, 0, 0, 0, 0, 0)`, [p.id]);
    const after = await profile(p.id);
    expect(after.bruises).toBe(2); // one healed (8h), correct
    const ageMinutes = (Date.now() - new Date(after.bruises_at).getTime()) / 60000;
    expect(ageMinutes).toBeGreaterThan(7 * 60 + 58); // the 7h59m towards the next bruise carry over
    expect(ageMinutes).toBeLessThan(8 * 60);
  });
});
