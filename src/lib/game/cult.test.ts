/**
 * The cult layer: pages, the Chronicle, legends, vows, the Hour and the Keeper.
 * Pure rules first, then the real services against the Supabase-like harness.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import * as svc from "@/lib/game/fight-service";
import { afterFight, takeVow, unlockPage } from "@/lib/game/cult";
import { checkVow, hourWindow, isHourOpen, LORE, LORE_PAGES, orderRank, qualifiesAsLegend } from "@/lib/cult";
import { BEATS, type Move } from "@/lib/game/engine";
import { keeperMove, seededRng } from "@/lib/game/bots";
import type { Fight, Profile } from "@/lib/types";

describe("pure rules", () => {
  it("the Hour is the last Friday of the month, 21:00 to 24:00 UTC", () => {
    const w = hourWindow(new Date("2026-12-02T12:00:00Z"));
    expect(w.start.toISOString()).toBe("2026-12-25T21:00:00.000Z");
    expect(w.end.toISOString()).toBe("2026-12-26T00:00:00.000Z");
    expect(w.open).toBe(false);
    expect(isHourOpen(new Date("2026-12-25T22:30:00Z"))).toBe(true);
    expect(isHourOpen(new Date("2026-12-26T00:00:00Z"))).toBe(false);
    // After this month's Hour, the next one is next month's last Friday.
    expect(hourWindow(new Date("2026-12-27T00:00:00Z")).start.toISOString()).toBe("2027-01-29T21:00:00.000Z");
    // A month whose last day is a Friday.
    expect(hourWindow(new Date("2027-04-01T00:00:00Z")).start.toISOString()).toBe("2027-04-30T21:00:00.000Z");
  });

  it("every page has a title, a hint and text", () => {
    for (const p of LORE_PAGES) {
      expect(LORE[p].title.length).toBeGreaterThan(2);
      expect(LORE[p].hint.length).toBeGreaterThan(5);
      expect(LORE[p].text.length).toBeGreaterThan(0);
    }
  });

  it("standing in the order follows deeds", () => {
    expect(orderRank({ fought: false, scars: 0, wins: 0, legend: false }).key).toBe("stranger");
    expect(orderRank({ fought: true, scars: 0, wins: 0, legend: false }).key).toBe("initiate");
    expect(orderRank({ fought: true, scars: 1, wins: 0, legend: false }).key).toBe("blooded");
    expect(orderRank({ fought: true, scars: 3, wins: 2, legend: false }).key).toBe("marked");
    expect(orderRank({ fought: true, scars: 5, wins: 10, legend: false }).key).toBe("old_hand");
    expect(orderRank({ fought: true, scars: 0, wins: 0, legend: true }).key).toBe("legend");
    expect(qualifiesAsLegend({ wins: 25, respect: 1150, is_house: false }, 5)).toBe(true);
    expect(qualifiesAsLegend({ wins: 25, respect: 1150, is_house: false }, 4)).toBe(false);
    expect(qualifiesAsLegend({ wins: 99, respect: 1500, is_house: true }, 9)).toBe(false);
  });

  it("vows are one short line of words", () => {
    expect(checkVow("  I   never   quit  ")).toEqual({ ok: true, vow: "I never quit" });
    expect(checkVow("no").ok).toBe(false);
    expect(checkVow("x".repeat(91)).ok).toBe(false);
    expect(checkVow("visit https://spam.example").ok).toBe(false);
    expect(checkVow("I will beat @someone").ok).toBe(false);
  });

  it("the Keeper answers what you keep throwing in the same slot", () => {
    const me = { hp: 100, maxHp: 100, stamina: 100 };
    // Opponent always opens with strike, then mixes the other slots.
    const oppMoves: Move[] = ["strike", "block", "grapple", "strike", "feint", "heavy", "strike", "grapple", "block", "strike", "heavy", "feint"];
    let answered = 0;
    for (let i = 0; i < 200; i++) {
      const m = keeperMove({ me, opp: me, myMoves: [], oppMoves }, 0, seededRng(`k${i}`));
      if (BEATS[m].includes("strike")) answered++;
    }
    expect(answered / 200).toBeGreaterThan(0.75);
  });
});

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});
afterEach(() => vi.useRealTimers());

const fight = async (id: string) => (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];
const profile = async (id: string) => (await h.sql<Profile>(`select * from profiles where id = $1`, [id]))[0];
const pages = async (id: string) => (await h.sql<{ page: string }>(`select page from lore_unlocks where user_id = $1 order by page`, [id])).map((r) => r.page);
const chronicle = async () => h.sql<{ kind: string; line: string; subject_id: string }>(`select kind, line, subject_id from chronicle order by created_at`);

/** A live fight where A finishes B in the first beat. */
async function liveKnockout(a: Profile, b: Profile) {
  const c = await svc.createChallenge(a, b.handle);
  await svc.acceptChallenge(b, c.fightId!);
  await h.sql(`update fights set b_hp = 10 where id = $1`, [c.fightId]);
  await svc.submitMove(a, c.fightId!, ["strike", "strike", "strike"]);
  await svc.submitMove(b, c.fightId!, ["grapple", "grapple", "grapple"]);
  const f = await fight(c.fightId!);
  expect(f.status).toBe("finished");
  return f;
}

describe("pages of the Unwritten", () => {
  it("a first fight opens the first page, a loss opens another, and nothing is written twice", async () => {
    const a = await makeFighter(h, "pg_a");
    const b = await makeFighter(h, "pg_b");
    const f = await liveKnockout(a, b);
    expect(await pages(a.id)).toContain("first_night");
    expect(await pages(a.id)).not.toContain("the_count");
    expect(await pages(b.id)).toEqual(expect.arrayContaining(["first_night", "the_count"]));

    // Running the after-fight step again (a retry) changes nothing.
    const before = (await h.sql(`select * from lore_unlocks`)).length;
    await afterFight(await fight(f.id), "a", await profile(a.id), await profile(b.id));
    expect((await h.sql(`select * from lore_unlocks`)).length).toBe(before);
  });

  it("finding every other page unlocks the last one", async () => {
    const a = await makeFighter(h, "pg_all");
    for (const p of LORE_PAGES.filter((x) => x !== "the_last_page")) await unlockPage(a.id, p);
    expect(await pages(a.id)).toContain("the_last_page");
  });

  it("pages are private: a fighter can only read their own", async () => {
    const a = await makeFighter(h, "priv_a");
    const b = await makeFighter(h, "priv_b");
    await unlockPage(a.id, "first_night");
    const seenByB = await h.run({ role: "authenticated", uid: b.id }, `select * from lore_unlocks`);
    expect(seenByB.rows).toEqual([]);
    const seenByA = await h.run({ role: "authenticated", uid: a.id }, `select * from lore_unlocks`);
    expect(seenByA.rows.length).toBe(1);
  });
});

describe("the Chronicle", () => {
  it("an upset goes in once, with the gap", async () => {
    const a = await makeFighter(h, "under_dog");
    const b = await makeFighter(h, "top_dog", { respect: 1200 });
    const f = await liveKnockout(a, b);
    const rows = await chronicle();
    const upset = rows.filter((r) => r.kind === "giant_slayer");
    expect(upset).toHaveLength(1);
    expect(upset[0].line).toContain("200");
    await afterFight(await fight(f.id), "a", await profile(a.id), await profile(b.id));
    expect((await chronicle()).filter((r) => r.kind === "giant_slayer")).toHaveLength(1);
  });

  it("the first fighter ever to land a named combo is written down; the second isn't", async () => {
    const a = await makeFighter(h, "namer_a");
    const b = await makeFighter(h, "namer_b");
    const c = await svc.createChallenge(a, b.handle);
    await svc.acceptChallenge(b, c.fightId!);
    await svc.submitMove(a, c.fightId!, ["strike", "strike", "heavy"]);
    await svc.submitMove(b, c.fightId!, ["grapple", "grapple", "grapple"]);
    expect(await pages(a.id)).toContain("a_name");
    const firsts = (await chronicle()).filter((r) => r.kind === "first_name");
    expect(firsts).toHaveLength(1);
    expect(firsts[0].line).toContain("One-Two Bomb");

    const x = await makeFighter(h, "namer_x");
    const y = await makeFighter(h, "namer_y");
    const d = await svc.createChallenge(x, y.handle);
    await svc.acceptChallenge(y, d.fightId!);
    await svc.submitMove(x, d.fightId!, ["strike", "strike", "heavy"]);
    await svc.submitMove(y, d.fightId!, ["grapple", "grapple", "grapple"]);
    expect(await pages(x.id)).toContain("a_name");
    expect((await chronicle()).filter((r) => r.kind === "first_name")).toHaveLength(1);
  });

  it("the Chronicle is readable by every fighter", async () => {
    const a = await makeFighter(h, "reader_a");
    const b = await makeFighter(h, "reader_b", { respect: 1200 });
    await liveKnockout(a, b);
    const c = await makeFighter(h, "reader_c");
    expect((await h.run({ role: "authenticated", uid: c.id }, `select * from chronicle`)).rows.length).toBeGreaterThan(0);
  });
});

describe("vows and legends", () => {
  it("a vow is spoken once and can't be changed", async () => {
    const a = await makeFighter(h, "vower");
    expect((await takeVow(a, "I finish what I start")).ok).toBe(true);
    expect((await profile(a.id)).vow).toBe("I finish what I start");
    expect(await pages(a.id)).toContain("the_vow");
    const again = await takeVow(await profile(a.id), "Something else");
    expect(again.ok).toBe(false);
    expect((await profile(a.id)).vow).toBe("I finish what I start");
  });

  it("a fighter who qualifies becomes a legend after their next real fight, once, with their vow in the Chronicle", async () => {
    const a = await makeFighter(h, "old_lion", { wins: 24, respect: 1200 });
    const b = await makeFighter(h, "young_cub", { respect: 1200 });
    await takeVow(a, "Nobody leaves my corner alone");
    for (const kind of ["first_blood", "comeback", "iron_jaw", "full_distance"]) {
      await h.sql(`insert into scars (user_id, kind) values ($1, $2)`, [a.id, kind]);
    }
    await liveKnockout(await profile(a.id), b); // win 25 and knockout_artist, scar 5
    const lion = await profile(a.id);
    expect(lion.legend_at).not.toBeNull();
    const legend = (await chronicle()).filter((r) => r.kind === "legend");
    expect(legend).toHaveLength(1);
    expect(legend[0].line).toContain("Nobody leaves my corner alone");

    await liveKnockout(await profile(a.id), b);
    expect((await chronicle()).filter((r) => r.kind === "legend")).toHaveLength(1);
    expect((await profile(a.id)).legend_at).toEqual(lion.legend_at);
  });

  it("nobody can make themselves a legend or rewrite their vow from the browser", async () => {
    const a = await makeFighter(h, "cheater");
    const as = { role: "authenticated" as const, uid: a.id };
    const upd = await h.run(as, `update profiles set legend_at = now(), vow = 'xyz' where id = '${a.id}'`).catch(() => ({ affectedRows: 0 }));
    expect(upd.affectedRows ?? 0).toBe(0);
    expect((await profile(a.id)).legend_at).toBeNull();
    await expect(h.run(as, `insert into chronicle (key, kind, subject_id, line) values ('k', 'legend', '${a.id}', 'I am a legend')`)).rejects.toThrow();
    await expect(h.run(as, `insert into lore_unlocks (user_id, page) values ('${a.id}', 'the_last_page')`)).rejects.toThrow();
  });
});

describe("the Hour and the Keeper", () => {
  it("the Keeper isn't in the Basement and won't fight outside the Hour", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
    const a = await makeFighter(h, "seeker");
    const res = await svc.startPracticeFight(a, "the_keeper", "house");
    expect(res.ok).toBe(false);
    const listed = await h.sql(`select handle from profiles where is_house and not house_hidden`);
    expect(listed.map((r) => r.handle)).not.toContain("the_keeper");
  });

  it("during the Hour the Keeper fights, and everyone who fights gets the page", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-25T22:00:00Z"));
    const a = await makeFighter(h, "night_owl");
    const res = await svc.startPracticeFight(a, "the_keeper", "house");
    expect(res.ok, (res as { error?: string }).error).toBe(true);
    const done = await svc.throwInTowel(a, res.fightId!);
    expect(done.ok).toBe(true);
    expect(await pages(a.id)).toEqual(expect.arrayContaining(["first_night", "the_hour", "the_count"]));
    expect(await pages(a.id)).not.toContain("the_keeper");
  });

  it("beating the Keeper opens his page and goes in the Chronicle", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-25T22:00:00Z"));
    const a = await makeFighter(h, "keeper_beater");
    const res = await svc.startPracticeFight(a, "the_keeper", "house");
    // Out of gas and one hit from done: whatever he plans, he stumbles and the strike lands.
    await h.sql(`update fights set b_hp = 1, b_stamina = 0 where id = $1`, [res.fightId]);
    await svc.submitMove(a, res.fightId!, ["strike", "strike", "strike"]);
    const f = await fight(res.fightId!);
    expect(f.winner_id).toBe(a.id);
    expect(await pages(a.id)).toContain("the_keeper");
    expect((await chronicle()).some((r) => r.kind === "keeper")).toBe(true);
  });
});
