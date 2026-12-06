/**
 * The Locker Room: members-only chapter chat, with leaders, reports and mutes.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import { hiddenMessages, hideMessage, muteMember, reportMessage, restoreMessage, roomFor, sendMessage, type Message } from "@/lib/game/locker";
import type { Profile } from "@/lib/types";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});

async function chapter(slug: string, leader: Profile, members: Profile[]) {
  const [c] = await h.sql<{ id: string }>(`insert into chapters (name, slug, leader_id) values ($1, $1, $2) returning id`, [slug, leader.id]);
  await h.sql(`insert into chapter_members (chapter_id, user_id, role) values ($1, $2, 'leader')`, [c.id, leader.id]);
  for (const m of members) await h.sql(`insert into chapter_members (chapter_id, user_id) values ($1, $2)`, [c.id, m.id]);
  return c.id;
}
const lastMessage = async () => (await h.sql<Message>(`select * from messages order by created_at desc limit 1`))[0];

describe("the locker room", () => {
  it("members talk; outsiders can't send or read", async () => {
    const boss = await makeFighter(h, "boss");
    const kid = await makeFighter(h, "kid");
    const outsider = await makeFighter(h, "outsider");
    await chapter("night-shift", boss, [kid]);
    expect((await sendMessage(kid, "who's fighting tonight?")).ok).toBe(true);
    expect((await sendMessage(outsider, "let me in")).ok).toBe(false);
    expect((await roomFor(boss))?.messages.map((m) => m.body)).toEqual(["who's fighting tonight?"]);
    expect(await roomFor(outsider)).toBeNull();
    // RLS: an outsider reading the table directly sees nothing; a member sees the room.
    expect((await h.as(outsider.id).from("messages").select("*")).data).toHaveLength(0);
    expect((await h.as(kid.id).from("messages").select("*")).data).toHaveLength(1);
  });

  it("blocks contact details and links", async () => {
    const boss = await makeFighter(h, "boss2");
    await chapter("crew-two", boss, []);
    expect((await sendMessage(boss, "pay me on paypal")).ok).toBe(false);
    expect((await sendMessage(boss, "https://x.com")).ok).toBe(false);
  });

  it("signed-in players can't write messages directly", async () => {
    const boss = await makeFighter(h, "boss3");
    const cid = await chapter("crew-three", boss, []);
    const res = await h.as(boss.id).from("messages").insert({ chapter_id: cid, author_id: boss.id, body: "sneaky" });
    expect(res.error).not.toBeNull();
  });

  it("the leader hides and mutes; members can't", async () => {
    const boss = await makeFighter(h, "boss4");
    const a = await makeFighter(h, "loud");
    const b = await makeFighter(h, "quiet");
    await chapter("crew-four", boss, [a, b]);
    await sendMessage(a, "something rude");
    const msg = await lastMessage();
    expect((await hideMessage(b, msg.id)).ok).toBe(false);
    expect((await hideMessage(boss, msg.id)).ok).toBe(true);
    expect((await roomFor(b))?.messages).toHaveLength(0);
    expect((await muteMember(b, a.id)).ok).toBe(false);
    expect((await muteMember(boss, a.id)).ok).toBe(true);
    expect((await sendMessage(a, "can I talk?")).ok).toBe(false);
    expect((await roomFor(a))?.mutedUntil).not.toBeNull();
  });

  it("three reports hide a message, each goes to the moderators, and a moderator can restore it", async () => {
    const boss = await makeFighter(h, "boss5");
    const author = await makeFighter(h, "author");
    const r = [await makeFighter(h, "rep1"), await makeFighter(h, "rep2"), await makeFighter(h, "rep3")];
    await chapter("crew-five", boss, [author, ...r]);
    await sendMessage(author, "trouble");
    const msg = await lastMessage();
    expect((await reportMessage(author, msg.id)).ok).toBe(false); // own message
    expect((await reportMessage(r[0], msg.id)).ok).toBe(true);
    expect((await reportMessage(r[0], msg.id)).ok).toBe(false); // twice
    await reportMessage(r[1], msg.id);
    expect((await lastMessage()).hidden_at).toBeNull();
    await reportMessage(r[2], msg.id);
    expect((await lastMessage()).hidden_at).not.toBeNull();
    expect(await h.sql(`select id from reports where kind = 'message' and subject_id = $1`, [author.id])).toHaveLength(3);

    const mod = await makeFighter(h, "the_mod", { moderator: true });
    expect((await hiddenMessages(mod)).map((m) => m.id)).toEqual([msg.id]);
    expect((await restoreMessage(boss, msg.id)).ok).toBe(false);
    expect((await restoreMessage(mod, msg.id)).ok).toBe(true);
    expect((await lastMessage()).hidden_at).toBeNull();
  });

  it("you don't see people you've blocked, or who blocked you", async () => {
    const boss = await makeFighter(h, "boss6");
    const a = await makeFighter(h, "pest");
    await chapter("crew-six", boss, [a]);
    await sendMessage(a, "hey boss");
    await h.sql(`insert into blocks (blocker_id, blocked_id) values ($1, $2)`, [boss.id, a.id]);
    expect((await roomFor(boss))?.messages).toHaveLength(0);
  });
});
