/**
 * The Wall: free posts, comments and reactions on every post, fight turns
 * included, with the Locker Room's filter and the moderators' reports.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import { playOutAs } from "@/test/ring-helpers";
import * as svc from "@/lib/game/fight-service";
import { answerMark, myTurns, postMark } from "@/lib/game/stairwell";
import { bestPlan } from "@/lib/game/ring-ai";
import { markEdges, type Mark } from "@/lib/game/stairwell";
import {
  commentOn, createPost, deleteOwn, hiddenOnWall, hideOnWall, reactOnWall, reportOnWall, restoreOnWall, wallFor,
} from "@/lib/game/wall";
import { orbitSlots, wallTextProblem, WALL_HIDE_AT } from "@/lib/game/wall-rules";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});

describe("posting", () => {
  it("anyone can post a few words; the wall shows newest first", async () => {
    const a = await makeFighter(h, "poster_a");
    const b = await makeFighter(h, "poster_b");
    expect((await createPost(a, "who's fighting tonight?")).ok).toBe(true);
    expect((await createPost(b, "me. anyone but the_keeper")).ok).toBe(true);
    const wall = await wallFor(a);
    expect(wall.posts.map((p) => p.post.body)).toEqual(["me. anyone but the_keeper", "who's fighting tonight?"]);
  });

  it("blocks links, contact details and payment handles, like the Locker Room", async () => {
    const a = await makeFighter(h, "filtered");
    for (const bad of ["join discord.gg/abc", "dm me at me@mail.com", "call +1 555 123 4567", "paypal me 5 bucks", "", "x".repeat(301)]) {
      expect((await createPost(a, bad)).ok).toBe(false);
    }
    expect(wallTextProblem("see www.site.com")).toMatch(/wall/);
    expect(await h.sql(`select * from posts`)).toHaveLength(0);
  });

  it("players can't write the wall directly, and anon can't read it", async () => {
    const a = await makeFighter(h, "direct");
    await createPost(a, "hello");
    expect((await h.as(a.id).from("posts").insert({ author_id: a.id, body: "sneaky" })).error).toBeTruthy();
    expect((await h.as(a.id).from("posts").select("*")).data).toHaveLength(1);
    const [anon] = await h.sql<{ ok: boolean }>(`select has_table_privilege('anon', 'public.posts', 'select') as ok`);
    expect(anon.ok).toBe(false);
  });
});

describe("comments and reactions", () => {
  it("every post takes comments and one reaction per fighter, toggled", async () => {
    const a = await makeFighter(h, "talker");
    const b = await makeFighter(h, "replier");
    const post = await createPost(a, "first win tonight");
    if (!post.ok) throw new Error(post.error);
    const c = await commentOn(b, post.id, "took you long enough");
    expect(c.ok).toBe(true);
    expect((await commentOn(b, post.id, "wa.me/123")).ok).toBe(false);

    expect(await reactOnWall(b, { kind: "post", id: post.id }, "fire")).toMatchObject({ ok: true, mine: "fire" });
    expect(await reactOnWall(b, { kind: "post", id: post.id }, "clap")).toMatchObject({ ok: true, mine: "clap" });
    expect(await reactOnWall(a, { kind: "post", id: post.id }, "clap")).toMatchObject({ ok: true, mine: "clap" });
    if (c.ok) expect(await reactOnWall(a, { kind: "comment", id: c.id }, "laugh")).toMatchObject({ ok: true, mine: "laugh" });

    let p = (await wallFor(b)).posts[0];
    expect(p.tally).toMatchObject({ clap: 2, fire: 0 });
    expect(p.mine).toBe("clap");
    expect(p.comments[0]).toMatchObject({ body: "took you long enough", tally: { laugh: 1 } });

    expect(await reactOnWall(b, { kind: "post", id: post.id }, "clap")).toMatchObject({ ok: true, mine: null });
    p = (await wallFor(b)).posts[0];
    expect(p.tally.clap).toBe(1);
    expect(p.mine).toBeNull();
    expect((await reactOnWall(b, { kind: "post", id: post.id }, "heart")).ok).toBe(false);
  });

  it("blocked fighters don't see or comment on each other", async () => {
    const a = await makeFighter(h, "blocker");
    const b = await makeFighter(h, "blocked");
    const post = await createPost(a, "quiet night");
    if (!post.ok) throw new Error(post.error);
    await h.sql(`insert into blocks (blocker_id, blocked_id) values ($1, $2)`, [a.id, b.id]);
    expect((await commentOn(b, post.id, "hey")).ok).toBe(false);
    expect((await wallFor(b)).posts).toHaveLength(0);
  });

  it("authors take back their own posts and comments, nobody else's", async () => {
    const a = await makeFighter(h, "author");
    const b = await makeFighter(h, "other");
    const post = await createPost(a, "oops");
    if (!post.ok) throw new Error(post.error);
    const c = await commentOn(b, post.id, "lol");
    if (!c.ok) throw new Error(c.error);
    expect((await deleteOwn(b, "post", post.id)).ok).toBe(false);
    expect((await deleteOwn(a, "comment", c.id)).ok).toBe(false);
    expect((await deleteOwn(b, "comment", c.id)).ok).toBe(true);
    expect((await deleteOwn(a, "post", post.id)).ok).toBe(true);
    expect(await h.sql(`select * from posts`)).toHaveLength(0);
  });
});

describe("moderation", () => {
  it(`${WALL_HIDE_AT} reports hide a post; it goes to the reports; a moderator restores it`, async () => {
    const a = await makeFighter(h, "loud");
    const post = await createPost(a, "something rude");
    if (!post.ok) throw new Error(post.error);
    expect((await reportOnWall(a, "post", post.id)).ok).toBe(false); // your own
    const reporters = [];
    for (let i = 0; i < WALL_HIDE_AT; i++) reporters.push(await makeFighter(h, `rep${i}`));
    for (const r of reporters) expect((await reportOnWall(r, "post", post.id)).ok).toBe(true);
    expect((await reportOnWall(reporters[0], "post", post.id)).ok).toBe(false); // already gone
    expect((await wallFor(reporters[0])).posts).toHaveLength(0);
    const reports = await h.sql<{ kind: string; subject_id: string }>(`select kind, subject_id from reports`);
    expect(reports).toHaveLength(WALL_HIDE_AT);
    expect(reports.every((r) => r.kind === "post" && r.subject_id === a.id)).toBe(true);
    // Players can't read who reported.
    expect((await h.as(a.id).from("wall_reports").select("*")).data ?? []).toHaveLength(0);

    const mod = await makeFighter(h, "mod", { moderator: true });
    expect((await restoreOnWall(reporters[1], "post", post.id)).ok).toBe(false);
    expect((await hiddenOnWall(mod)).map((x) => x.id)).toEqual([post.id]);
    expect((await restoreOnWall(mod, "post", post.id)).ok).toBe(true);
    expect((await wallFor(reporters[0])).posts).toHaveLength(1);
    expect((await hideOnWall(mod, "post", post.id)).ok).toBe(true);
    const log = await h.sql<{ action: string; target_kind: string }>(`select action, target_kind from mod_actions order by id`);
    expect(log.map((l) => l.action)).toEqual(["post_restored", "post_hidden"]);
  });
});

describe("fight turns on the wall", () => {
  async function markOne() {
    const me = await makeFighter(h, "marker");
    const start = await svc.startPracticeFight(me, "coin_flip", "house");
    const f = await playOutAs(h, start.fightId!, me);
    const turn = (await myTurns(me.id, f.id))!.turns[1].turn;
    const res = await postMark(me, f.id, turn, "what_now");
    if (!res.ok) throw new Error(res.error);
    const [mark] = await h.sql<Mark>(`select * from marks where id = $1`, [res.id]);
    return { me, mark };
  }

  it("a mark becomes a post that takes comments and reactions; comments stay closed until you answer", async () => {
    const { me, mark } = await markOne();
    const solver = await makeFighter(h, "solver", { wins: 5 });
    const peeker = await makeFighter(h, "peeker");
    const [post] = await h.sql<{ id: string }>(`select id from posts where mark_id = $1`, [mark.id]);
    expect(post).toBeTruthy();

    expect((await reactOnWall(peeker, { kind: "post", id: post.id }, "wow")).ok).toBe(true);
    expect((await commentOn(peeker, post.id, "no idea, guessing")).ok).toBe(true);
    const best = bestPlan(mark.board, 2, markEdges(mark)).plan;
    expect((await answerMark(solver, mark.id, best)).ok).toBe(true);
    expect((await commentOn(solver, post.id, "step back then jab")).ok).toBe(true);

    const peekView = (await wallFor(peeker)).posts[0];
    expect(peekView.mark?.id).toBe(mark.id);
    expect(peekView.commentsOpen).toBe(false);
    expect(peekView.comments.map((c) => c.body)).toEqual(["no idea, guessing", ""]); // own comment readable, the solver's not
    expect(peekView.answers).toBe(1);

    const authorView = (await wallFor(me)).posts[0];
    expect(authorView.commentsOpen).toBe(true);
    expect(authorView.comments.map((c) => c.body)).toEqual(["no idea, guessing", "step back then jab"]);
    expect(authorView.tally.wow).toBe(1);

    // RLS says the same: the peeker reading the table directly sees only their own comment.
    expect(((await h.as(peeker.id).from("post_comments").select("*")).data as unknown[]).length).toBe(1);
    expect(((await h.as(solver.id).from("post_comments").select("*")).data as unknown[]).length).toBe(2);
  });
});

describe("the orbit", () => {
  it("dots sit on the ring, clockwise from the top, never closer than an eighth of a turn", () => {
    const s = orbitSlots(2);
    expect(s[0].x).toBeCloseTo(0.5);
    expect(s[0].y).toBeCloseTo(0.05);
    expect(s[1].x).toBeGreaterThan(0.5);
    const many = orbitSlots(12);
    for (const p of many) expect(Math.hypot(p.x - 0.5, p.y - 0.5)).toBeCloseTo(0.45);
  });
});
