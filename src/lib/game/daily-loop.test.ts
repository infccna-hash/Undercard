/**
 * Daily loop: house fighters, ghosts, scars, weekly fight cards, rival, morning report.
 * Runs the real services against the Supabase-like harness.
 */
import { finishByKo as koNow, playOutAs } from "@/test/ring-helpers";
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import * as svc from "@/lib/game/fight-service";
import { startFightCard } from "@/lib/game/cards";
import { ghostIsReady } from "@/lib/game/opponents";
import { fightNight, getRival, morningReport } from "@/lib/daily";
import type { Fight, Profile } from "@/lib/types";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});

const fight = async (id: string) => (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];
const profile = async (id: string) => (await h.sql<Profile>(`select * from profiles where id = $1`, [id]))[0];

/** Plays a practice fight to the end, thinking one turn ahead. */
const playOut = (user: Profile, fightId: string) => playOutAs(h, fightId, user);

describe("house fighters", () => {
  it("eight house fighters exist and stay off the leaderboard math", async () => {
    const house = await h.sql(`select handle from profiles where is_house and not house_hidden order by house_order`);
    expect(house.map((r) => r.handle)).toEqual([
      "coin_flip", "the_wall", "haymaker", "the_liar", "clinch_king", "mirror_man", "counterpunch", "old_timer",
    ]);
    const standings = await h.sql(`select slug from chapter_standings`);
    expect(standings.find((s) => s.slug === "the-basement")).toBeUndefined();
  });

  it("a house fight answers every move at once and settles as practice", async () => {
    const me = await makeFighter(h, "rookie");
    const start = await svc.startPracticeFight(me, "the_wall", "house");
    expect(start.ok).toBe(true);
    const f = await playOut(me, start.fightId!);
    expect(f.status).toBe("finished");
    const rounds = await h.sql(`select * from fight_rounds where fight_id = $1`, [f.id]);
    expect(rounds.length).toBeGreaterThan(0);

    const p = await profile(me.id);
    expect(p.wins + p.losses + p.draws).toBe(0); // practice isn't on the fight record
    expect(p.respect - 1000).toBe(f.respect_delta_a); // a quarter-weight change
    expect(Math.abs(f.respect_delta_a!)).toBeLessThanOrEqual(8);
    expect(p.bruises).toBe(0); // the Basement makes you stronger: no bruises from house fights
    expect((await profile("00000000-0000-4000-a000-000000000002")).respect).toBe(950); // house respect is fixed
  });

  it("losing in the Basement leaves your bruises and their healing clock exactly as they were", async () => {
    const me = await makeFighter(h, "spiral");
    const at = new Date(Date.now() - 5 * 3600_000).toISOString(); // 5 h into healing the next bruise
    await h.sql(`update profiles set bruises = 3, bruises_at = $1 where id = $2`, [at, me.id]);
    for (const house of ["the_wall", "haymaker", "coin_flip"]) {
      const start = await svc.startPracticeFight({ ...me, bruises: 3, bruises_at: at }, house, "house");
      expect(start.ok).toBe(true);
      expect((await svc.throwInTowel(me, start.fightId!)).ok).toBe(true); // a loss
      const f = (await h.sql<{ status: string; winner_id: string | null }>(`select status, winner_id from fights where id = $1`, [start.fightId]))[0];
      expect(f.status).toBe("finished");
      expect(f.winner_id).not.toBe(me.id);
    }
    const p = await profile(me.id);
    expect(p.bruises).toBe(3);
    expect(new Date(p.bruises_at).toISOString()).toBe(at); // healing progress kept
  });

  it("only the first house fight per opponent per day is rated", async () => {
    const me = await makeFighter(h, "grinder");
    const first = await svc.startPracticeFight(me, "coin_flip", "house");
    await playOut(me, first.fightId!);
    const second = await svc.startPracticeFight(me, "coin_flip", "house");
    expect((await fight(second.fightId!)).rated).toBe(false);
    const done = await playOut(me, second.fightId!);
    expect(done.respect_delta_a).toBe(0);
  });

  it("starting again resumes the running fight instead of opening a second", async () => {
    const me = await makeFighter(h, "resumer");
    const a = await svc.startPracticeFight(me, "haymaker", "house");
    const b = await svc.startPracticeFight(me, "haymaker", "house");
    expect(b.fightId).toBe(a.fightId);
  });

  it("house fighters can't be called out to a live fight", async () => {
    const me = await makeFighter(h, "caller");
    const res = await svc.createChallenge(me, "old_timer");
    expect(res.ok).toBe(false);
  });

  it("throwing in the towel is a loss", async () => {
    const me = await makeFighter(h, "quitter");
    const start = await svc.startPracticeFight(me, "clinch_king", "house");
    expect((await svc.throwInTowel(me, start.fightId!)).ok).toBe(true);
    const f = await fight(start.fightId!);
    expect(f.end_reason).toBe("towel");
    expect(f.winner_id).toBe("00000000-0000-4000-a000-000000000005");
  });
});

describe("ghosts", () => {
  async function veteran(handle: string) {
    const v = await makeFighter(h, handle);
    // Two house fights give the veteran enough recorded decisions to leave a ghost.
    for (const opp of ["coin_flip", "the_wall"]) await playOut(v, (await svc.startPracticeFight(v, opp, "house")).fightId!);
    return v;
  }

  it("a player with too few rounds has no ghost yet", async () => {
    const fresh = await makeFighter(h, "newbie");
    const me = await makeFighter(h, "hunter");
    expect((await ghostIsReady(fresh.id)).ready).toBe(false);
    expect((await svc.startPracticeFight(me, "newbie", "ghost")).ok).toBe(false);
  });

  it("a ghost fight plays out, and the owner's ghost record and respect move", async () => {
    const owner = await veteran("veteran");
    const me = await makeFighter(h, "hunter2");
    expect((await ghostIsReady(owner.id)).ready).toBe(true);
    const ownerBefore = await profile(owner.id);

    const start = await svc.startPracticeFight(me, "veteran", "ghost");
    expect(start.ok).toBe(true);
    // The owner can't play their own ghost's fight.
    expect((await svc.submitMove(owner, start.fightId!, "strike")).ok).toBe(false);

    const f = await playOut(me, start.fightId!);
    expect(f.status).toBe("finished");
    const ownerAfter = await profile(owner.id);
    expect(ownerAfter.ghost_wins + ownerAfter.ghost_losses).toBe(ownerBefore.ghost_wins + ownerBefore.ghost_losses + (f.winner_id ? 1 : 0));
    expect(ownerAfter.respect - ownerBefore.respect).toBe(f.respect_delta_b);
    expect(ownerAfter.bruises).toBe(ownerBefore.bruises); // a ghost takes no bruises home

    // The owner sees it in their morning report, and the two are now rivals.
    const report = await morningReport(h.as(owner.id) as never, { ...ownerAfter, report_seen_at: new Date(Date.now() - 3_600_000).toISOString() });
    expect(report.ghostFights).toHaveLength(1);
    const rival = await getRival(h.as(me.id) as never, await profile(me.id));
    expect(rival?.rival.id).toBe(owner.id);
    expect(rival?.ghostReady).toBe(true);
    const night = await fightNight(h.as(me.id) as never, await profile(me.id), rival);
    expect(night?.mode).toBe("ghost");
    expect(night?.done).not.toBeNull(); // already fought tonight
  });

  it("apply_ghost_stats is closed to signed-in users", async () => {
    const me = await makeFighter(h, "sneaky");
    const res = await h.as(me.id).rpc("apply_ghost_stats", { p_user_id: me.id, p_respect_delta: 999, p_win: 1, p_loss: 0 });
    expect(res.error).not.toBeNull();
  });
});

describe("fight night for a brand-new player", () => {
  it("points at the first house fighter they haven't beaten", async () => {
    const me = await makeFighter(h, "brandnew");
    const night = await fightNight(h.as(me.id) as never, me, null);
    expect(night?.mode).toBe("house");
    expect(night?.opponent.handle).toBe("coin_flip");
    expect(night?.done).toBeNull();
  });
});

describe("scars", () => {
  it("a first win earns first blood, once", async () => {
    const me = await makeFighter(h, "scarred");
    for (let i = 0; i < 6; i++) {
      const s = await svc.startPracticeFight(me, "coin_flip", "house");
      await playOut(me, s.fightId!);
      const scars = await h.sql(`select kind from scars where user_id = $1`, [me.id]);
      if (scars.some((x) => x.kind === "first_blood")) {
        expect(scars.filter((x) => x.kind === "first_blood")).toHaveLength(1);
        return;
      }
    }
    throw new Error("no win in 6 fights against Coin Flip");
  });
});

describe("weekly fight card", () => {
  async function chapterOf(n: number) {
    const people: Profile[] = [];
    for (let i = 0; i < n; i++) people.push(await makeFighter(h, `card_${i}`, { respect: 1200 - i * 20 }));
    const cid = "33333333-3333-4333-8333-333333333333";
    await h.sql(`insert into chapters (id, name, slug, leader_id) values ($1, 'Night Shift', 'night-shift', $2)`, [cid, people[0].id]);
    for (const [i, p] of people.entries()) {
      await h.sql(`insert into chapter_members (chapter_id, user_id, role) values ($1, $2, $3)`, [cid, p.id, i === 0 ? "leader" : "member"]);
    }
    return { cid, people };
  }

  async function finishByKo(fightId: string, winner: Profile, _loser: Profile) {
    await koNow(h, fightId, winner);
    expect((await fight(fightId)).status).toBe("finished");
  }

  it("needs at least four members", async () => {
    const { people } = await chapterOf(3);
    expect((await startFightCard(people[0])).ok).toBe(false);
  });

  it("only the leader can start it, once a week", async () => {
    const { people } = await chapterOf(4);
    expect((await startFightCard(people[1])).ok).toBe(false);
    expect((await startFightCard(people[0])).ok).toBe(true);
    expect((await startFightCard(people[0])).ok).toBe(false);
  });

  it("seeds 1v4 and 2v3, advances winners, crowns a champion with a scar", async () => {
    const { people } = await chapterOf(4);
    const started = await startFightCard(people[0]);
    expect(started.ok).toBe(true);
    const res = started as { ok: true; cardId: string };
    const r1 = await h.sql<{ slot: number; seed_a: number; seed_b: number; fight_id: string }>(
      `select * from fight_card_matches where card_id = $1 and round = 1 order by slot`, [res.cardId]);
    expect(r1.map((m) => [m.seed_a, m.seed_b])).toEqual([[1, 4], [2, 3]]);
    const f1 = await fight(r1[0].fight_id);
    expect(f1.mode).toBe("card");
    expect(f1.status).toBe("active");

    // Upset in match 1: seed 4 wins. Seed 2 wins match 2.
    await finishByKo(r1[0].fight_id, people[3], people[0]);
    expect(await h.sql(`select 1 from fight_card_matches where card_id = $1 and round = 2`, [res.cardId])).toHaveLength(0);
    await finishByKo(r1[1].fight_id, people[1], people[2]);

    const final = (await h.sql<{ a_id: string; b_id: string; fight_id: string }>(
      `select * from fight_card_matches where card_id = $1 and round = 2`, [res.cardId]))[0];
    expect([final.a_id, final.b_id]).toEqual([people[3].id, people[1].id]);

    await finishByKo(final.fight_id, people[3], people[1]);
    const card = (await h.sql<{ status: string; champion_id: string }>(`select * from fight_cards where id = $1`, [res.cardId]))[0];
    expect(card.status).toBe("finished");
    expect(card.champion_id).toBe(people[3].id);
    expect(await h.sql(`select 1 from scars where user_id = $1 and kind = 'card_champion'`, [people[3].id])).toHaveLength(1);
    // Card fights count on the real fight record.
    expect((await profile(people[3].id)).wins).toBe(2);
  });
});
