import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import { MAX_OPEN_REQUESTS, answerRequest, requestToJoin, searchFighters, withdrawRequest } from "@/lib/game/finder";
import type { Profile } from "@/lib/types";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});

async function chapterLedBy(leader: Profile, name: string) {
  const [c] = await h.sql<{ id: string }>(`insert into chapters (name, slug, leader_id) values ($1, $2, $3) returning id`, [name, name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), leader.id]);
  await h.sql(`insert into chapter_members (chapter_id, user_id, role) values ($1, $2, 'leader')`, [c.id, leader.id]);
  return c.id;
}
const inbox = (id: string) => h.sql<{ title: string; kind: string }>(`select * from notifications where user_id = $1 order by id`, [id]);

describe("finding fighters", () => {
  it("matches handle or name, handle-starts first, never yourself or the house", async () => {
    const me = await makeFighter(h, "me_myself");
    await makeFighter(h, "nightshift", { display_name: "Night Shift", respect: 1100 });
    await makeFighter(h, "the_knight", { respect: 1300 });
    await makeFighter(h, "brick", { display_name: "Knightmare", respect: 1200 });
    await makeFighter(h, "knight_house", { is_house: true, house_style: "wall" });
    const hits = await searchFighters(me.id, "@Night");
    expect(hits.map((x) => x.handle)).toEqual(["nightshift", "the_knight", "brick"]);
    expect((await searchFighters(me.id, "me_my")).length).toBe(0);
  });

  it("an empty search lists the most respected; junk characters are harmless", async () => {
    const me = await makeFighter(h, "searcher");
    await makeFighter(h, "low", { respect: 900 });
    await makeFighter(h, "high", { respect: 1400 });
    expect((await searchFighters(me.id, "")).map((x) => x.handle)).toEqual(["high", "low"]);
    expect(await searchFighters(me.id, "%_,()")).toHaveLength(2);
  });
});

describe("asking to join a chapter", () => {
  it("the leader is told, lets them in, and the asker's other requests close", async () => {
    const lead1 = await makeFighter(h, "lead_one");
    const lead2 = await makeFighter(h, "lead_two");
    const asker = await makeFighter(h, "asker");
    const c1 = await chapterLedBy(lead1, "Basement Nine");
    const c2 = await chapterLedBy(lead2, "Rooftop");
    expect((await requestToJoin(asker, c1, "let me in")).ok).toBe(true);
    expect((await requestToJoin(asker, c2, "")).ok).toBe(true);
    expect((await inbox(lead1.id))[0].title).toContain("wants into Basement Nine");

    expect((await answerRequest(lead2, (await h.sql<{ id: string }>(`select id from chapter_requests where chapter_id = $1`, [c1]))[0].id, true)).ok).toBe(false); // not their chapter
    const [r1] = await h.sql<{ id: string }>(`select id from chapter_requests where chapter_id = $1`, [c1]);
    expect((await answerRequest(lead1, r1.id, true)).ok).toBe(true);
    expect(await h.sql(`select 1 from chapter_members where chapter_id = $1 and user_id = $2`, [c1, asker.id])).toHaveLength(1);
    const statuses = await h.sql<{ chapter_id: string; status: string }>(`select chapter_id, status from chapter_requests where user_id = $1`, [asker.id]);
    expect(Object.fromEntries(statuses.map((s) => [s.chapter_id, s.status]))).toEqual({ [c1]: "accepted", [c2]: "withdrawn" });
    expect((await inbox(asker.id)).at(-1)!.title).toBe("You're in Basement Nine");
    expect((await answerRequest(lead1, r1.id, true)).ok).toBe(false); // can't answer twice
  });

  it("no double asks, a cap on open requests, nobody already in a chapter, and withdrawing works", async () => {
    const asker = await makeFighter(h, "eager");
    const ids: string[] = [];
    for (let i = 0; i <= MAX_OPEN_REQUESTS; i++) ids.push(await chapterLedBy(await makeFighter(h, `leader_${i}`), `Crew${i}`));
    expect((await requestToJoin(asker, ids[0], "")).ok).toBe(true);
    expect((await requestToJoin(asker, ids[0], "")).ok).toBe(false);
    for (let i = 1; i < MAX_OPEN_REQUESTS; i++) expect((await requestToJoin(asker, ids[i], "")).ok).toBe(true);
    expect((await requestToJoin(asker, ids[MAX_OPEN_REQUESTS], "")).ok).toBe(false);
    const [r] = await h.sql<{ id: string }>(`select id from chapter_requests where chapter_id = $1`, [ids[0]]);
    expect((await withdrawRequest(asker, r.id)).ok).toBe(true);
    expect((await requestToJoin(asker, ids[MAX_OPEN_REQUESTS], "")).ok).toBe(true);

    const member = await makeFighter(h, "already_in");
    await h.sql(`insert into chapter_members (chapter_id, user_id) values ($1, $2)`, [ids[1], member.id]);
    expect((await requestToJoin(member, ids[2], "")).ok).toBe(false);
  });

  it("a turned-away fighter hears about it; requests are private to the asker and that chapter's leader", async () => {
    const lead = await makeFighter(h, "boss");
    const asker = await makeFighter(h, "hopeful");
    const nosy = await makeFighter(h, "nosy");
    const c = await chapterLedBy(lead, "Night Crew");
    await requestToJoin(asker, c, "please");
    expect((await h.as(asker.id).from("chapter_requests").select("*")).data).toHaveLength(1);
    expect((await h.as(lead.id).from("chapter_requests").select("*")).data).toHaveLength(1);
    expect((await h.as(nosy.id).from("chapter_requests").select("*")).data).toEqual([]);
    const [r] = await h.sql<{ id: string }>(`select id from chapter_requests`);
    expect((await answerRequest(lead, r.id, false)).ok).toBe(true);
    expect((await inbox(asker.id)).at(-1)!.title).toBe("Night Crew turned you away");
    expect(await h.sql(`select 1 from chapter_members where user_id = $1`, [asker.id])).toHaveLength(0);
  });
});
