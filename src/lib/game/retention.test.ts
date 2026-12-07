/**
 * The come-back layer: outbox and notifications, quick fights and timers,
 * weekly rules, predictions, taunts, grudge matches, chapter wars, mentors, seasons.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import * as svc from "@/lib/game/fight-service";
import { drainEvents } from "@/lib/game/outbox";
import { predict } from "@/lib/game/predictions";
import { sendTaunt } from "@/lib/game/taunts";
import { grudgeStatus, offerGrudge, respondGrudge } from "@/lib/game/grudges";
import { closeFinishedWars, declareWar, respondWar } from "@/lib/game/wars";
import { offerMentorship, respondMentorship } from "@/lib/game/mentors";
import { closeSeason, seasonOf } from "@/lib/game/seasons";
import { costOf, counterShareOf, edgesFor, regenOf, ruleForWeek, RULE_KEYS } from "@/lib/game/engine";
import { closeIn, finishByKo } from "@/test/ring-helpers";
import type { Fight, Profile } from "@/lib/types";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});
afterEach(() => vi.useRealTimers());

const fight = async (id: string) => (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];
const profile = async (id: string) => (await h.sql<Profile>(`select * from profiles where id = $1`, [id]))[0];
const inbox = async (id: string) => h.sql<{ kind: string; title: string; dedupe: string }>(`select kind, title, dedupe from notifications where user_id = $1 order by id`, [id]);

async function start(a: Profile, b: Profile, opts: { quick?: boolean } = {}) {
  const c = await svc.createChallenge(a, b.handle, opts);
  expect(c.ok, (c as { error?: string }).error).toBe(true);
  expect((await svc.acceptChallenge(b, c.fightId!)).ok).toBe(true);
  return c.fightId!;
}

/** Finish an active fight with the challenger (or `winner`) knocking the other out with one strike. */
async function knockout(id: string, winner: "a" | "b" = "a") {
  const f = await fight(id);
  await finishByKo(h, id, { id: winner === "a" ? f.challenger_id : f.opponent_id });
  const done = await fight(id);
  expect(done.status).toBe("finished");
  return done;
}

describe("outbox and notifications", () => {
  it("a whole fight notifies the right people once each", async () => {
    const a = await makeFighter(h, "note_a");
    const b = await makeFighter(h, "note_b");
    const c = await svc.createChallenge(a, b.handle);
    expect((await inbox(b.id)).map((n) => n.kind)).toEqual(["challenge_sent"]);
    await svc.acceptChallenge(b, c.fightId!);
    expect((await inbox(a.id)).map((n) => n.kind)).toEqual(["challenge_accepted"]);

    // Only whoever's up next is nudged.
    await svc.submitMove(a, c.fightId!, "block");
    expect((await inbox(b.id)).filter((n) => n.kind === "turn_resolved")).toHaveLength(1);
    expect((await inbox(a.id)).filter((n) => n.kind === "turn_resolved")).toHaveLength(0);
    await svc.submitMove(b, c.fightId!, ["block"]);
    expect((await inbox(a.id)).filter((n) => n.kind === "turn_resolved")).toHaveLength(1);
    expect((await inbox(a.id)).at(-1)!.title).toContain("Your move");

    await knockout(c.fightId!);
    expect((await inbox(a.id)).at(-1)!.title).toContain("You beat");
    expect((await inbox(b.id)).at(-1)!.title).toContain("beat you");

    const before = (await h.sql(`select * from notifications`)).length;
    await drainEvents();
    expect((await h.sql(`select * from notifications`)).length).toBe(before);
    expect(await h.sql(`select * from events where processed_at is null`)).toEqual([]);
  });

  it("if a request dies before running its events, the next drain does everything it missed", async () => {
    const a = await makeFighter(h, "crash_a");
    const b = await makeFighter(h, "crash_b");
    const id = await start(a, b);
    await closeIn(h, id, { toMove: "a", b: { hp: 5 } });
    // The settle commits, but the drain right after it can't read the outbox.
    h.faults.push({ table: "events", op: "select" });
    await svc.submitMove(a, id, "strike");
    expect((await fight(id)).status).toBe("finished");
    expect((await profile(a.id)).wins).toBe(1); // stats are part of the settle itself
    expect(await h.sql(`select * from scars where user_id = $1`, [a.id])).toEqual([]);

    await drainEvents();
    expect((await h.sql<{ kind: string }>(`select kind from scars where user_id = $1`, [a.id])).map((r) => r.kind)).toContain("first_blood");
    expect((await inbox(a.id)).some((n) => n.kind === "fight_finished")).toBe(true);
  });

  it("an event claimed by a worker that died is picked up again later", async () => {
    const a = await makeFighter(h, "stale_a");
    await h.sql(`insert into events (kind, payload, claimed_at) values ('intel_circulating', $1, now() - interval '10 minutes')`, [{ subject: a.id, share_id: "x" }]);
    await drainEvents();
    expect((await inbox(a.id)).map((n) => n.kind)).toEqual(["intel_circulating"]);
  });
});

describe("quick fights and turn timers", () => {
  it("blitz: 45 seconds a turn; the clock covers up for a late fighter, and three in a row loses", async () => {
    const a = await makeFighter(h, "quick_a");
    const b = await makeFighter(h, "quick_b");
    const id = await start(a, b, { quick: true });
    expect((await fight(id)).turn_seconds).toBe(45);
    await svc.submitMove(a, id, "advance");
    expect((await svc.blitzTimeout(a, id)).ok).toBe(false); // still time
    expect((await svc.claimForfeit(a, id)).ok).toBe(false); // no forfeits in blitz
    const late = () => h.sql(`update fights set last_action_at = now() - interval '46 seconds' where id = $1`, [id]);

    // b runs out: the clock plays a cover-up for them, and it's a's move again.
    await late();
    expect(await svc.blitzTimeout(a, id)).toEqual({ ok: true });
    let f = await fight(id);
    expect([f.status, f.end_reason, f.current_round]).toEqual(["active", null, 3]);
    expect(svc.boardOf(f).toMove).toBe("a");
    expect((await h.sql<{ beats: string[]; auto: boolean }>(`select beats, auto from fight_moves where fight_id = $1 and fighter_id = $2`, [id, b.id]))[0]).toEqual({ beats: ["block"], auto: true });
    // Calling it twice (both screens) doesn't play two turns.
    expect((await svc.blitzTimeout(b, id)).ok).toBe(false);

    await svc.submitMove(a, id, "rest");
    await late();
    expect((await svc.blitzTimeout(b, id)).ok).toBe(true); // the late fighter's own screen can call it too
    f = await fight(id);
    expect(f.status).toBe("active"); // two clock turns in a row so far; the third time out loses
    await svc.submitMove(a, id, "rest");
    await late();
    expect(await svc.blitzTimeout(a, id)).toEqual({ ok: true, forfeit: true });
    f = await fight(id);
    expect(f.status).toBe("finished");
    expect(f.end_reason).toBe("forfeit");
    expect(f.winner_id).toBe(a.id);
    // Blitz moves its own rating, not respect.
    expect([f.respect_delta_a, f.respect_delta_b]).toEqual([0, 0]);
    expect([f.blitz_delta_a, f.blitz_delta_b]).toEqual([16, -16]);
    const ps = await h.sql<{ id: string; respect: number; blitz_rating: number; wins: number }>(`select id, respect, blitz_rating, wins from profiles where id in ($1, $2)`, [a.id, b.id]);
    expect(ps.find((p) => p.id === a.id)).toMatchObject({ respect: 1000, blitz_rating: 1016, wins: 1 });
    expect(ps.find((p) => p.id === b.id)).toMatchObject({ respect: 1000, blitz_rating: 984 });
  });

  it("blitz: a turn of your own resets the count", async () => {
    const a = await makeFighter(h, "qr_a");
    const b = await makeFighter(h, "qr_b");
    const id = await start(a, b, { quick: true });
    const late = () => h.sql(`update fights set last_action_at = now() - interval '46 seconds' where id = $1`, [id]);
    for (let i = 0; i < 2; i++) {
      await svc.submitMove(a, id, "rest");
      await late();
      await svc.blitzTimeout(a, id);
    }
    await svc.submitMove(a, id, "rest");
    await svc.submitMove(b, id, "rest"); // b is back
    await svc.submitMove(a, id, "rest");
    await late();
    expect(await svc.blitzTimeout(a, id)).toEqual({ ok: true });
    expect((await fight(id)).status).toBe("active");
  });

  it("a quick challenge goes cold after ten minutes", async () => {
    const a = await makeFighter(h, "cold_a");
    const b = await makeFighter(h, "cold_b");
    const c = await svc.createChallenge(a, b.handle, { quick: true });
    await h.sql(`update fights set created_at = now() - interval '11 minutes' where id = $1`, [c.fightId]);
    expect((await svc.acceptChallenge(b, c.fightId!)).ok).toBe(false);
    expect((await fight(c.fightId!)).status).toBe("cancelled");
  });

  it("newcomers get 12 hours a turn, regulars 24", async () => {
    const rookie = await makeFighter(h, "rook");
    const vet = await makeFighter(h, "vet_x", { wins: 10 });
    const vet2 = await makeFighter(h, "vet_y", { wins: 10 });
    const r = await svc.createChallenge(vet, rookie.handle);
    const v = await svc.createChallenge(vet, vet2.handle);
    expect((await fight(r.fightId!)).turn_seconds).toBe(12 * 3600);
    expect((await fight(v.fightId!)).turn_seconds).toBe(24 * 3600);
  });
});

describe("weekly rules", () => {
  it("new fights are standard now that the rotation is retired, and a fight keeps the rule it started under", async () => {
    const weeks = Array.from({ length: 8 }, (_, i) => ruleForWeek(new Date(Date.UTC(2026, 0, 5 + 7 * i)).toISOString().slice(0, 10)));
    expect(new Set(weeks)).toEqual(new Set(["standard"]));
    const a = await makeFighter(h, "rule_a");
    const b = await makeFighter(h, "rule_b");
    const id = await start(a, b);
    expect((await fight(id)).rule_key).toBe(svc.currentRule());
  });

  it("rules change the numbers the engine uses", () => {
    expect(costOf("grapple", edgesFor([], "cheap_grapple"))).toBe(2);
    expect(costOf("feint", edgesFor([], "cheap_feint"))).toBe(0);
    expect(regenOf(edgesFor([], "second_wind"))).toBe(3);
    expect(counterShareOf(edgesFor([], "counter_week"))).toBe(1);
    expect(counterShareOf(edgesFor(["ring_general"], "counter_week"))).toBe(1.5);
    expect(costOf("grapple", edgesFor([], "standard"))).toBe(3);
  });
});

describe("watch and predict", () => {
  it("spectators call who'll be ahead after the turn; fighters can't; calls settle when it's played", async () => {
    const a = await makeFighter(h, "pred_a");
    const b = await makeFighter(h, "pred_b");
    const fan = await makeFighter(h, "pred_fan");
    const doubter = await makeFighter(h, "pred_doubt");
    const id = await start(a, b);
    expect((await predict(a, id, "a")).ok).toBe(false);
    expect((await predict(fan, id, "a")).ok).toBe(true);
    expect((await predict(fan, id, "b")).ok).toBe(false);
    expect((await predict(doubter, id, "b")).ok).toBe(true);
    await closeIn(h, id, { toMove: "a" });
    await svc.submitMove(a, id, "strike");
    const rows = await h.sql<{ user_id: string; correct: boolean }>(`select user_id, correct from predictions where fight_id = $1`, [id]);
    expect(rows.find((r) => r.user_id === fan.id)!.correct).toBe(true);
    expect(rows.find((r) => r.user_id === doubter.id)!.correct).toBe(false);
  });
});

describe("taunts", () => {
  it("only the winner gets the last word, once, and the loser hears it", async () => {
    const a = await makeFighter(h, "taunt_a");
    const b = await makeFighter(h, "taunt_b");
    const id = await start(a, b);
    await knockout(id);
    expect((await sendTaunt(b, id, "respect")).ok).toBe(false);
    expect((await sendTaunt(a, id, "nope")).ok).toBe(false);
    expect((await sendTaunt(a, id, "same_time")).ok).toBe(true);
    expect((await sendTaunt(a, id, "saw_it")).ok).toBe(false);
    expect((await inbox(b.id)).some((n) => n.kind === "taunt_sent")).toBe(true);
  });
});

describe("grudge matches", () => {
  it("unlocks after three real fights, plays games back to back, and ends at two wins", async () => {
    const a = await makeFighter(h, "grudge_a");
    const b = await makeFighter(h, "grudge_b");
    expect((await offerGrudge(a, b.id)).ok).toBe(false);
    for (let i = 0; i < 3; i++) await knockout(await start(a, b));
    expect((await grudgeStatus(a.id, b.id)).eligible).toBe(true);
    expect((await offerGrudge(a, b.id)).ok).toBe(true);
    expect((await offerGrudge(b, a.id)).ok).toBe(false); // one open grudge per pair

    const g = (await h.sql<{ id: string }>(`select id from grudges`))[0];
    const res = await respondGrudge(b, g.id, true);
    expect(res.ok).toBe(true);
    const game1 = await fight(res.fightId!);
    expect(game1.grudge_id).toBe(g.id);
    expect(game1.status).toBe("active");

    await knockout(game1.id, game1.challenger_id === a.id ? "a" : "b"); // a wins game 1
    const game2 = (await h.sql<Fight>(`select * from fights where grudge_id = $1 and status = 'active'`, [g.id]))[0];
    expect(game2).toBeDefined();
    expect(game2.challenger_id).toBe(b.id); // sides alternate
    await knockout(game2.id, "b"); // a (side b this time) wins game 2

    const done = (await h.sql<{ status: string; winner_id: string; a_wins: number }>(`select * from grudges where id = $1`, [g.id]))[0];
    expect(done.status).toBe("finished");
    expect(done.winner_id).toBe(a.id);
    expect(done.a_wins).toBe(2);
    expect((await h.sql(`select * from chronicle where kind = 'grudge'`))).toHaveLength(1);
    expect((await h.sql<{ kind: string }>(`select kind from scars where user_id = $1`, [a.id])).map((r) => r.kind)).toContain("grudge_settled");
    expect(await h.sql(`select * from fights where grudge_id = $1 and status = 'active'`, [g.id])).toEqual([]);
  });
});

describe("chapter wars", () => {
  async function chapter(slug: string, leader: Profile, members: Profile[]) {
    const [{ id }] = await h.sql<{ id: string }>(`insert into chapters (name, slug, leader_id) values ($1, $1, $2) returning id`, [slug, leader.id]);
    await h.sql(`insert into chapter_members (chapter_id, user_id, role) values ($1, $2, 'leader')`, [id, leader.id]);
    for (const m of members) await h.sql(`insert into chapter_members (chapter_id, user_id) values ($1, $2)`, [id, m.id]);
    return id;
  }

  it("runs 48 hours, scores each real fight once, and crowns a winner", async () => {
    const la = await makeFighter(h, "lead_a");
    const lb = await makeFighter(h, "lead_b");
    const ma = await makeFighter(h, "mem_a");
    const ca = await chapter("red", la, [ma]);
    const cb = await chapter("blue", lb, []);
    expect((await declareWar(ma, "blue")).ok).toBe(false); // members can't declare
    expect((await declareWar(la, "blue")).ok).toBe(true);
    const war = (await h.sql<{ id: string }>(`select id from chapter_wars`))[0];
    expect((await respondWar(la, war.id, true)).ok).toBe(false); // the declarer can't accept their own
    expect((await respondWar(lb, war.id, true)).ok).toBe(true);

    await knockout(await start(ma, lb)); // red scores
    await knockout(await start(la, lb)); // red again
    const scored = (await h.sql<{ score_a: number; score_b: number }>(`select * from chapter_wars where id = $1`, [war.id]))[0];
    expect([scored.score_a, scored.score_b]).toEqual([2, 0]);
    await drainEvents(); // re-running changes nothing
    expect((await h.sql(`select * from war_points`))).toHaveLength(2);

    await h.sql(`update chapter_wars set ends_at = now() - interval '1 minute' where id = $1`, [war.id]);
    await closeFinishedWars();
    const done = (await h.sql<{ status: string; winner_chapter: string }>(`select * from chapter_wars where id = $1`, [war.id]))[0];
    expect(done.status).toBe("finished");
    expect(done.winner_chapter).toBe(ca);
    expect(cb).not.toBe(ca);
    expect(await h.sql(`select * from chronicle where kind = 'war'`)).toHaveLength(1);
    await closeFinishedWars();
    expect(await h.sql(`select * from chronicle where kind = 'war'`)).toHaveLength(1);
  });
});

describe("mentors", () => {
  it("a veteran vouches, the newcomer wins their first real fight, both get a scar; beating the mentor doesn't count", async () => {
    const vet = await makeFighter(h, "sensei", { wins: 12 });
    const kid = await makeFighter(h, "kid");
    const rando = await makeFighter(h, "rando");
    expect((await offerMentorship(rando, kid.id)).ok).toBe(false); // not enough wins
    expect((await offerMentorship(vet, kid.id)).ok).toBe(true);
    expect((await respondMentorship(kid, true)).ok).toBe(true);

    await knockout(await start(kid, vet)); // beat the mentor: no
    expect((await h.sql<{ status: string }>(`select status from mentorships`))[0].status).toBe("active");
    await knockout(await start(kid, rando)); // the real first win
    expect((await h.sql<{ status: string }>(`select status from mentorships`))[0].status).toBe("completed");
    expect((await h.sql<{ kind: string }>(`select kind from scars where user_id = $1`, [vet.id])).map((r) => r.kind)).toContain("sponsor");
    expect((await h.sql<{ kind: string }>(`select kind from scars where user_id = $1`, [kid.id])).map((r) => r.kind)).toContain("vouched_for");
  });
});

describe("seasons", () => {
  it("a finished month's top three go in the Chronicle once", async () => {
    const a = await makeFighter(h, "season_a");
    const b = await makeFighter(h, "season_b");
    const id = await start(a, b);
    await knockout(id);
    const nov = seasonOf(new Date("2026-11-15T00:00:00Z"));
    await h.sql(`update fights set finished_at = '2026-11-20T12:00:00Z' where id = $1`, [id]);
    expect(await closeSeason(nov, new Date("2026-11-25T00:00:00Z"))).toBe(false); // not over yet
    expect(await closeSeason(nov, new Date("2026-12-02T00:00:00Z"))).toBe(true);
    expect(await closeSeason(nov, new Date("2026-12-02T00:00:00Z"))).toBe(false);
    const awards = await h.sql<{ place: number; user_id: string }>(`select * from season_awards order by place`);
    expect(awards[0].user_id).toBe(a.id);
    expect((await h.sql(`select * from chronicle where kind = 'season'`)).length).toBe(awards.length);
    expect((await inbox(a.id)).some((n) => n.kind === "season_closed")).toBe(true);
  });
});
