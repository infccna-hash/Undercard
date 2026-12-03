import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import * as svc from "@/lib/game/fight-service";
import { LIMITS, RATED_MEETINGS_PER_DAY, allow, block, claimLeadership, expireChallenges, handOver, report, unblock } from "@/lib/game/safety";
import { requestToJoin, searchFighters } from "@/lib/game/finder";
import { finishByKo } from "@/test/ring-helpers";
import type { Fight, Profile } from "@/lib/types";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});
const fight = async (id: string) => (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];
const profile = async (id: string) => (await h.sql<Profile>(`select * from profiles where id = $1`, [id]))[0];

describe("rate limits", () => {
  it("count per fighter within a window, then refuse", async () => {
    const a = await makeFighter(h, "spammer");
    const b = await makeFighter(h, "calm");
    const max = LIMITS.search[1];
    for (let i = 0; i < max; i++) expect(await allow("search", a.id)).toBe(true);
    expect(await allow("search", a.id)).toBe(false);
    expect(await allow("search", b.id)).toBe(true); // someone else's counter is separate
  });

  it("challenges are capped per hour", async () => {
    const a = await makeFighter(h, "caller");
    const targets = await Promise.all(Array.from({ length: LIMITS.challenge[1] + 1 }, (_, i) => makeFighter(h, `target${i}`)));
    const results = [];
    for (const t of targets) results.push((await svc.createChallenge(a, t.handle)).ok);
    expect(results.filter(Boolean)).toHaveLength(LIMITS.challenge[1]);
    expect(results.at(-1)).toBe(false);
  });
});

describe("blocking", () => {
  it("stops challenges both ways, calls off open ones, hides them from search, and can be undone", async () => {
    const me = await makeFighter(h, "blocker");
    const pest = await makeFighter(h, "pest");
    const c = await svc.createChallenge(pest, me.handle);
    expect((await block(me, pest.id)).ok).toBe(true);
    expect((await fight(c.fightId!)).status).toBe("cancelled");
    expect((await svc.createChallenge(pest, me.handle)).ok).toBe(false);
    expect((await svc.createChallenge(me, pest.handle)).ok).toBe(false);
    expect((await searchFighters(me.id, "pest")).length).toBe(0);
    expect((await searchFighters(pest.id, "blocker")).length).toBe(0);
    await unblock(me, pest.id);
    expect((await svc.createChallenge(pest, me.handle)).ok).toBe(true);
  });

  it("a blocked fighter can't ask into the blocker's chapter; the block list is private", async () => {
    const lead = await makeFighter(h, "leader_b");
    const pest = await makeFighter(h, "pest_b");
    const [ch] = await h.sql<{ id: string }>(`insert into chapters (name, slug, leader_id) values ('Crew', 'crew', $1) returning id`, [lead.id]);
    await h.sql(`insert into chapter_members (chapter_id, user_id, role) values ($1, $2, 'leader')`, [ch.id, lead.id]);
    await block(lead, pest.id);
    expect((await requestToJoin(pest, ch.id, "")).ok).toBe(false);
    expect((await h.as(pest.id).from("blocks").select("*")).data).toEqual([]);
    expect((await h.as(lead.id).from("blocks").select("*")).data).toHaveLength(1);
  });
});

describe("reports", () => {
  it("are stored privately and checked", async () => {
    const me = await makeFighter(h, "reporter");
    const them = await makeFighter(h, "subject");
    expect((await report(me, them.id, "vow", "slur in their vow")).ok).toBe(true);
    expect((await report(me, them.id, "nonsense", "")).ok).toBe(false);
    expect((await report(me, me.id, "vow", "")).ok).toBe(false);
    expect((await h.as(me.id).from("reports").select("*")).data).toHaveLength(1);
    expect((await h.as(them.id).from("reports").select("*")).data).toEqual([]);
  });
});

describe("UC-07 farming: the same pair only moves respect a few times a day", () => {
  it("the 4th live fight in a day between the same two is unrated and moves no respect", async () => {
    const a = await makeFighter(h, "farmer");
    const b = await makeFighter(h, "feeder");
    let lastRespect = (await profile(a.id)).respect;
    for (let i = 0; i < RATED_MEETINGS_PER_DAY + 1; i++) {
      const c = await svc.createChallenge(a, b.handle);
      await svc.acceptChallenge(b, c.fightId!);
      const f = await fight(c.fightId!);
      expect(f.rated).toBe(i < RATED_MEETINGS_PER_DAY);
      await finishByKo(h, c.fightId!, a);
      const now = (await profile(a.id)).respect;
      if (i < RATED_MEETINGS_PER_DAY) expect(now).toBeGreaterThan(lastRespect);
      else expect(now).toBe(lastRespect);
      lastRespect = now;
    }
    expect((await profile(a.id)).wins).toBe(RATED_MEETINGS_PER_DAY + 1); // the record still counts
  });
});

describe("UC-09 challenges expire", () => {
  it("a challenge nobody answered closes after 72 hours and the challenger hears about it", async () => {
    const a = await makeFighter(h, "patient");
    const b = await makeFighter(h, "absent");
    const c = await svc.createChallenge(a, b.handle);
    expect(await expireChallenges()).toBe(0);
    await h.sql(`update fights set created_at = now() - interval '73 hours' where id = $1`, [c.fightId]);
    expect(await expireChallenges()).toBe(1);
    const f = await fight(c.fightId!);
    expect([f.status, f.end_reason]).toEqual(["cancelled", "expired"]);
    expect((await svc.acceptChallenge(b, c.fightId!)).ok).toBe(false);
    expect((await h.sql<{ title: string }>(`select title from notifications where user_id = $1 and kind = 'challenge_expired'`, [a.id]))).toHaveLength(1);
    expect(await expireChallenges()).toBe(0); // idempotent
    expect((await svc.createChallenge(a, b.handle)).ok).toBe(true); // the pair is free again
  });

  it("accepting a stale challenge that the sweep hasn't reached yet is refused too", async () => {
    const a = await makeFighter(h, "old_a");
    const b = await makeFighter(h, "old_b");
    const c = await svc.createChallenge(a, b.handle);
    await h.sql(`update fights set created_at = now() - interval '4 days' where id = $1`, [c.fightId]);
    expect((await svc.acceptChallenge(b, c.fightId!)).ok).toBe(false);
  });
});

describe("UC-10 chapters outlive their leader", () => {
  async function crew() {
    const lead = await makeFighter(h, "old_leader");
    const first = await makeFighter(h, "first_in");
    const second = await makeFighter(h, "second_in");
    const [ch] = await h.sql<{ id: string }>(`insert into chapters (name, slug, leader_id) values ('Old Crew', 'old-crew', $1) returning id`, [lead.id]);
    await h.sql(`insert into chapter_members (chapter_id, user_id, role, joined_at) values ($1, $2, 'leader', now() - interval '30 days'), ($1, $3, 'member', now() - interval '20 days'), ($1, $4, 'member', now() - interval '10 days')`, [ch.id, lead.id, first.id, second.id]);
    await h.sql(`update profiles set last_seen_at = now() where id in ($1, $2)`, [first.id, second.id]);
    return { ch: ch.id, lead, first, second };
  }
  const leaderOf = async (ch: string) => (await h.sql<{ leader_id: string }>(`select leader_id from chapters where id = $1`, [ch]))[0].leader_id;

  it("a leader can hand over to a member", async () => {
    const { ch, lead, second } = await crew();
    expect((await handOver(lead, second.id)).ok).toBe(true);
    expect(await leaderOf(ch)).toBe(second.id);
    expect((await h.sql<{ role: string }>(`select role from chapter_members where user_id = $1`, [lead.id]))[0].role).toBe("member");
  });

  it("after two weeks away, the longest-standing active member can claim it, and only them", async () => {
    const { ch, lead, first, second } = await crew();
    await h.sql(`update profiles set last_seen_at = now() where id = $1`, [lead.id]);
    expect((await claimLeadership(first)).ok).toBe(false); // the leader is around
    await h.sql(`update profiles set last_seen_at = now() - interval '15 days' where id = $1`, [lead.id]);
    expect((await claimLeadership(second)).ok).toBe(false); // first in line goes first
    expect((await claimLeadership(first)).ok).toBe(true);
    expect(await leaderOf(ch)).toBe(first.id);
  });

  it("skips members who've gone quiet too", async () => {
    const { ch, lead, first, second } = await crew();
    await h.sql(`update profiles set last_seen_at = now() - interval '15 days' where id in ($1, $2)`, [lead.id, first.id]);
    expect((await claimLeadership(second)).ok).toBe(true);
    expect(await leaderOf(ch)).toBe(second.id);
  });
});

describe("UC-11 bruise healing keeps its progress", () => {
  it("a fight no longer throws away hours of healing towards the next bruise", async () => {
    const a = await makeFighter(h, "healer");
    const b = await makeFighter(h, "other");
    // 3 bruises, last change 10 hours ago: 1 healed, 2 hours into the next.
    await h.sql(`update profiles set bruises = 3, bruises_at = now() - interval '10 hours' where id = $1`, [a.id]);
    const c = await svc.createChallenge(a, b.handle);
    await svc.acceptChallenge(b, c.fightId!);
    await finishByKo(h, c.fightId!, a); // +1 bruise for the winner
    const p = await profile(a.id);
    expect(p.bruises).toBe(3); // 3 - 1 healed + 1
    const hoursAgo = (Date.now() - new Date(p.bruises_at).getTime()) / 3_600_000;
    expect(hoursAgo).toBeGreaterThan(1.9); // the 2 hours of progress were kept
    expect(hoursAgo).toBeLessThan(2.1);
  });
});
