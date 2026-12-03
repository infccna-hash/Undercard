/**
 * Intel, rumours, skills and trades, against the Supabase-like harness.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import * as svc from "@/lib/game/fight-service";
import { circulatingCount, myFiles, receivedFiles, shareIntel } from "@/lib/game/intel";
import { gradeClaim, postRumour, talkCount, tipsterRecords, visibleRumours, type Rumour } from "@/lib/game/rumours";
import { equipSkills, ownedSkills, teachSkill, usableSkills } from "@/lib/game/skills";
import { cancelOffer, makeOffer, respondToOffer } from "@/lib/game/offers";
import { buildGhostModel } from "@/lib/game/bots";
import { legalPlans, type Action } from "@/lib/game/ring";
import { closeIn, playOutAs } from "@/test/ring-helpers";
import type { Fight, Profile } from "@/lib/types";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});
const fight = async (id: string) => (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];
const profile = async (id: string) => (await h.sql<Profile>(`select * from profiles where id = $1`, [id]))[0];

/** A live fight between two players with fixed habits: their move whenever it's possible, otherwise step in. */
async function liveFight(x: Profile, y: Profile, xMove: string, yMove: string) {
  const c = await svc.createChallenge(x, y.handle);
  expect(c.ok, (c as { error?: string }).error).toBe(true);
  await svc.acceptChallenge(y, c.fightId!);
  for (let i = 0; i < 60; i++) {
    const f = await fight(c.fightId!);
    if (f.status !== "active") break;
    const b = svc.boardOf(f);
    const habit = (b.toMove === "a" ? xMove : yMove) as Action;
    const legal = legalPlans(b).map((p) => p.join());
    const plan = [[habit, habit], [habit], ["advance", habit], ["advance"], ["rest"], ["block"]].find((p) => legal.includes(p.join()))!;
    await svc.submitMove(b.toMove === "a" ? x : y, c.fightId!, plan);
  }
  return c.fightId!;
}

const playPractice = async (user: Profile, handle: string, mode: "house" | "ghost") => {
  const s = await svc.startPracticeFight(user, handle, mode);
  expect(s.ok, (s as { error?: string }).error).toBe(true);
  return playOutAs(h, s.fightId!, user);
};

describe("intel", () => {
  it("you hold a file on everyone you fought, built from what they did", async () => {
    const me = await makeFighter(h, "scout");
    const them = await makeFighter(h, "brute");
    await liveFight(me, them, "strike", "grapple");
    const [file] = await myFiles(me.id);
    expect(file.targetId).toBe(them.id);
    expect(file.samples).toBeGreaterThanOrEqual(3);
    const fav = Object.entries(file.model.overall).sort((p, q) => q[1] - p[1])[0][0];
    expect(fav).toBe("grapple"); // they grapple whenever they can
    expect(file.tells.join(" ")).toMatch(/grapple/);
  });

  it("sharing hands over a verified snapshot, and the subject learns only a count", async () => {
    const me = await makeFighter(h, "scout2");
    const them = await makeFighter(h, "brute2");
    const friend = await makeFighter(h, "friend2");
    await liveFight(me, them, "strike", "grapple");
    expect((await shareIntel(me, friend.id, them.id)).ok).toBe(true);
    const [got] = await receivedFiles(friend.id, them.id);
    expect(got.fromId).toBe(me.id);
    expect(got.fresh).toBe(true);
    expect(await circulatingCount(them.id, new Date(Date.now() - 60_000).toISOString())).toBe(1);
    // The subject can't read the share through the API.
    expect((await h.as(them.id).from("intel_shares").select("*")).data).toEqual([]);
  });

  it("you can't share a file you don't have", async () => {
    const me = await makeFighter(h, "nofile");
    const them = await makeFighter(h, "stranger");
    const friend = await makeFighter(h, "pal");
    expect((await shareIntel(me, friend.id, them.id)).ok).toBe(false);
  });

  it("a ghost isn't the person: fighting someone's ghost gives no file on them", async () => {
    const owner = await makeFighter(h, "haunted");
    for (const opp of ["coin_flip", "the_wall"]) await playPractice(owner, opp, "house");
    const me = await makeFighter(h, "exorcist");
    await playPractice(me, "haunted", "ghost");
    expect(await myFiles(me.id, owner.id)).toEqual([]);
    // ...but the owner's ghost saw the challenger play, so the owner gets a file on them.
    expect((await myFiles(owner.id, me.id)).length).toBe(1);
  });
});

describe("rumours", () => {
  it("are built from fixed pieces, capped per day, and hidden from their subject", async () => {
    const me = await makeFighter(h, "gossip");
    const subj = await makeFighter(h, "target");
    const ear = await makeFighter(h, "listener");
    expect((await postRumour(me, { subjectHandle: "target", claim: "opens_with", move: "heavy", audience: "listener" })).ok).toBe(true);
    expect((await postRumour(me, { subjectHandle: "target", claim: "bad_claim", move: "heavy", audience: "listener" })).ok).toBe(false);
    expect((await postRumour(me, { subjectHandle: "gossip", claim: "loves", move: "heavy", audience: "listener" })).ok).toBe(false);
    for (let i = 0; i < 4; i++) await postRumour(me, { subjectHandle: "target", claim: "loves", move: "block", audience: "listener" });
    expect((await postRumour(me, { subjectHandle: "target", claim: "loves", move: "feint", audience: "listener" })).ok).toBe(false);

    expect((await visibleRumours(ear.id)).length).toBe(5);
    expect((await h.as(subj.id).from("rumours").select("*")).data).toEqual([]);
    expect(await talkCount(subj.id, new Date(Date.now() - 60_000).toISOString())).toBe(5);
  });

  it("chapter rumours reach every member", async () => {
    const a = await makeFighter(h, "cha");
    const b = await makeFighter(h, "chb");
    const subj = await makeFighter(h, "chsubj");
    const cid = "44444444-4444-4444-8444-444444444444";
    await h.sql(`insert into chapters (id, name, slug, leader_id) values ($1,'Crew','crew',$2)`, [cid, a.id]);
    await h.sql(`insert into chapter_members (chapter_id, user_id, role) values ($1,$2,'leader'),($1,$3,'member')`, [cid, a.id, b.id]);
    expect((await postRumour(a, { subjectHandle: subj.handle, claim: "folds_to", move: "block", audience: "chapter" })).ok).toBe(true);
    expect((await visibleRumours(b.id)).length).toBe(1);
  });

  it("are graded after 72 hours against how the subject really fights", async () => {
    const liar = await makeFighter(h, "liar");
    const honest = await makeFighter(h, "honest");
    const subj = await makeFighter(h, "grappler");
    const ear = await makeFighter(h, "ear");
    // Give the subject a clear habit: grapple, always.
    await liveFight(subj, ear, "grapple", "feint");
    await liveFight(subj, honest, "grapple", "feint");
    await postRumour(honest, { subjectHandle: "grappler", claim: "loves", move: "grapple", audience: "ear" });
    await postRumour(liar, { subjectHandle: "grappler", claim: "loves", move: "heavy", audience: "ear" });
    await h.sql(`update rumours set created_at = now() - interval '73 hours'`);
    const graded = await visibleRumours(ear.id);
    const byAuthor = Object.fromEntries(graded.map((r) => [r.author_id, r.verdict]));
    expect(byAuthor[honest.id]).toBe("true");
    expect(byAuthor[liar.id]).toBe("bluff");
    const rec = await tipsterRecords([honest.id, liar.id]);
    expect(rec.get(honest.id)).toEqual({ true: 1, bluff: 0 });
    expect(rec.get(liar.id)).toEqual({ true: 0, bluff: 1 });
  });

  it("grading rules", () => {
    // Grapples a lot; steps back every time they take a strike.
    const model = buildGhostModel(
      Array.from({ length: 12 }, (_, i) =>
        i % 3 === 0 ? ({ move: "retreat", round: 2, prevOpp: "strike" } as const) : ({ move: "grapple", round: (i % 3) + 1, prevOpp: "heavy" } as const),
      ),
    );
    const r = (claim: Rumour["claim"], move: Rumour["move"]) => gradeClaim({ claim, move, after_move: null }, model);
    expect(r("loves", "grapple")).toBe(true);
    expect(r("loves", "heavy")).toBe(false);
    expect(r("folds_to", "strike")).toBe(true); // after a strike, they back off
    expect(r("folds_to", "heavy")).toBe(false); // after a heavy, they grapple
    expect(gradeClaim({ claim: "loves", move: "heavy", after_move: null }, buildGhostModel([]))).toBeNull();
  });
});

describe("skills", () => {
  it("beating a house fighter teaches their skill, once", async () => {
    const me = await makeFighter(h, "student");
    for (let i = 0; i < 8; i++) {
      const f = await playPractice(me, "coin_flip", "house");
      if (f.winner_id === me.id) break;
    }
    const skills = await ownedSkills(me.id);
    expect(skills.map((s) => s.skill)).toContain("quick_jab");
    expect(skills.filter((s) => s.skill === "quick_jab")).toHaveLength(1);
  });

  it("you can only equip what you own, two at most, and fights snapshot the loadout", async () => {
    const me = await makeFighter(h, "loadout");
    const opp = await makeFighter(h, "plain");
    await h.sql(`insert into fighter_skills (user_id, skill, source) values ($1,'iron_guard','house'),($1,'slippery','house'),($1,'finisher','house')`, [me.id]);
    expect((await equipSkills(me, ["iron_guard", "heavy_hands"])).ok).toBe(false);
    expect((await equipSkills(me, ["iron_guard", "slippery", "finisher"])).ok).toBe(false);
    expect((await equipSkills(me, ["iron_guard", "slippery"])).ok).toBe(true);
    const fresh = await profile(me.id);
    const c = await svc.createChallenge(fresh, opp.handle);
    await svc.acceptChallenge(opp, c.fightId!);
    expect((await fight(c.fightId!)).a_skills).toEqual(["iron_guard", "slippery"]);
    // Iron guard applies in the fight: a strike into that guard does nothing at all.
    await closeIn(h, c.fightId!, { toMove: "a" });
    await svc.submitMove(fresh, c.fightId!, "block");
    await svc.submitMove(opp, c.fightId!, "strike");
    const [hit] = await h.sql<{ damage_to_a: number }>(`select damage_to_a from fight_rounds where fight_id = $1 and actor = 'b'`, [c.fightId]);
    expect(hit.damage_to_a).toBe(0);
  });

  it("teaching gives the student the skill for good and benches the teacher's copy for 24 hours", async () => {
    const t = await makeFighter(h, "teacher");
    const s = await makeFighter(h, "pupil");
    await h.sql(`insert into fighter_skills (user_id, skill, source) values ($1,'heavy_hands','house')`, [t.id]);
    await h.sql(`update profiles set equipped_skills = '{heavy_hands}' where id = $1`, [t.id]);
    expect((await teachSkill(t.id, s.id, "heavy_hands")).ok).toBe(true);
    expect((await ownedSkills(s.id)).map((x) => x.skill)).toEqual(["heavy_hands"]);
    expect(await usableSkills(await profile(t.id))).toEqual([]); // cooling down
    const third = await makeFighter(h, "third");
    expect((await teachSkill(t.id, third.id, "heavy_hands")).ok).toBe(false);
    expect((await teachSkill(s.id, s.id, "heavy_hands")).ok).toBe(false);
  });
});

describe("trades", () => {
  it("a gift settles at once; a trade waits, then swaps both sides", async () => {
    const a = await makeFighter(h, "trader_a");
    const b = await makeFighter(h, "trader_b");
    const x = await makeFighter(h, "subject_x");
    await liveFight(a, x, "strike", "feint");
    await h.sql(`insert into fighter_skills (user_id, skill, source) values ($1,'clinch_master','house')`, [b.id]);

    // Trade: A's file on X for B's Clinch master lesson.
    const offer = await makeOffer(a, "trader_b", { kind: "intel", target: x.id }, { kind: "skill", skill: "clinch_master" }, "fair swap");
    expect(offer).toEqual({ ok: true, settled: false });
    const [row] = await h.sql<{ id: string; status: string }>(`select * from offers`);
    expect(row.status).toBe("pending");
    expect(await receivedFiles(b.id)).toEqual([]);

    expect((await respondToOffer(b, row.id, true)).ok).toBe(true);
    expect((await receivedFiles(b.id)).length).toBe(1);
    expect((await ownedSkills(a.id)).map((s) => s.skill)).toEqual(["clinch_master"]);
    // Accepting twice does nothing.
    expect((await respondToOffer(b, row.id, true)).ok).toBe(false);

    // Gift: B passes A's file on... nothing B holds, so it's refused up front.
    expect((await makeOffer(b, "trader_a", { kind: "intel", target: x.id }, null)).ok).toBe(false);
  });

  it("a trade falls through if a side can't deliver any more", async () => {
    const a = await makeFighter(h, "flaky_a");
    const b = await makeFighter(h, "flaky_b");
    await h.sql(`insert into fighter_skills (user_id, skill, source) values ($1,'slippery','house'),($2,'finisher','house')`, [a.id, b.id]);
    await makeOffer(a, "flaky_b", { kind: "skill", skill: "slippery" }, { kind: "skill", skill: "finisher" });
    const [row] = await h.sql<{ id: string }>(`select id from offers`);
    // B learns Slippery elsewhere first.
    await h.sql(`insert into fighter_skills (user_id, skill, source) values ($1,'slippery','taught')`, [b.id]);
    const res = await respondToOffer(b, row.id, true);
    expect(res.ok).toBe(false);
    expect((await h.sql<{ status: string }>(`select status from offers`))[0].status).toBe("failed");
  });

  it("only the sender can cancel, and only while pending", async () => {
    const a = await makeFighter(h, "can_a");
    const b = await makeFighter(h, "can_b");
    await h.sql(`insert into fighter_skills (user_id, skill, source) values ($1,'slippery','house'),($2,'finisher','house')`, [a.id, b.id]);
    await makeOffer(a, "can_b", { kind: "skill", skill: "slippery" }, { kind: "skill", skill: "finisher" });
    const [row] = await h.sql<{ id: string }>(`select id from offers`);
    expect((await cancelOffer(b, row.id)).ok).toBe(false);
    expect((await cancelOffer(a, row.id)).ok).toBe(true);
    expect((await respondToOffer(b, row.id, true)).ok).toBe(false);
  });
});
