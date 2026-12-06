/**
 * Contracts, phase 1: fixed-price jobs paid in a lesson or a file, checked by the game.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import { cancelContract, deliverContract, eligible, postContract, progressOf, takeContract, type Contract } from "@/lib/game/contracts";
import type { Profile } from "@/lib/types";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});

const seasoned = (handle: string) => makeFighter(h, handle, { wins: 3, losses: 2, created_at: "2026-01-01T00:00:00Z" });
const contract = async (id: string) => (await h.sql<Contract>(`select * from contracts where id = $1`, [id]))[0];
const teach = (who: Profile, skill: string) => h.sql(`insert into fighter_skills (user_id, skill, source) values ($1, $2, 'house')`, [who.id, skill]);

async function fightBetween(a: Profile, b: Profile, mode = "live", winner: Profile | null = a) {
  await h.sql(
    `insert into fights (challenger_id, opponent_id, status, mode, winner_id, end_reason, finished_at, accepted_at)
     values ($1, $2, 'finished', $3, $4, 'knockout', now(), now())`,
    [a.id, b.id, mode, winner?.id ?? null],
  );
}

describe("who can use contracts", () => {
  it("needs 5 real fights and a week", async () => {
    expect(eligible(await makeFighter(h, "newbie"))).not.toBeNull();
    expect(eligible(await makeFighter(h, "fresh_vet", { wins: 5 }))).not.toBeNull(); // too new
    expect(eligible(await seasoned("old_hand"))).toBeNull();
  });
});

describe("a sparring contract", () => {
  it("pays the lesson for fights played, win or lose", async () => {
    const client = await seasoned("client");
    const hand = await seasoned("hand");
    await teach(client, "quick_jab");
    const posted = await postContract(client, { kind: "sparring", count: 2, days: 3, price: { kind: "skill", skill: "quick_jab" } });
    expect(posted.ok).toBe(true);
    const id = (posted as { id: string }).id;
    expect((await takeContract(client, id)).ok).toBe(false); // your own
    expect((await takeContract(hand, id)).ok).toBe(true);
    expect((await takeContract(await seasoned("late"), id)).ok).toBe(false);
    expect((await cancelContract(client, id)).ok).toBe(false); // taken: the hand gets their chance

    expect((await deliverContract(hand, id)).ok).toBe(false); // nothing done yet
    await fightBetween(client, hand, "live", client); // the hand lost: still counts
    await fightBetween(hand, client, "live", null); // a draw: still counts
    await fightBetween(hand, await seasoned("someone_else")); // not with the client
    await fightBetween(client, await seasoned("third_wheel")); // the client with someone else
    expect(await progressOf(await contract(id))).toBe(2);
    expect((await deliverContract(hand, id)).ok).toBe(true);
    expect((await contract(id)).status).toBe("paid");
    expect(await h.sql(`select skill from fighter_skills where user_id = $1 and skill = 'quick_jab'`, [hand.id])).toHaveLength(1);
    expect((await deliverContract(hand, id)).ok).toBe(false); // paid once
    const events = await h.sql<{ kind: string }>(`select kind from contract_events where contract_id = $1 order by id`, [id]);
    expect(events.map((e) => e.kind)).toEqual(["posted", "taken", "delivered", "paid"]);
  });

  it("goes on the client's record as failed when the price can't be paid", async () => {
    const client = await seasoned("broke");
    const hand = await seasoned("worker");
    await teach(client, "finisher");
    const id = ((await postContract(client, { kind: "ghost_work", count: 1, days: 2, price: { kind: "skill", skill: "finisher" } })) as { id: string }).id;
    await takeContract(hand, id);
    await fightBetween(hand, client, "ghost", client);
    await h.sql(`update fighter_skills set cooldown_until = now() + interval '1 day' where user_id = $1`, [client.id]);
    const res = await deliverContract(hand, id);
    expect(res.ok).toBe(false);
    expect((await contract(id)).status).toBe("failed");
  });

  it("expires after the deadline with nothing paid", async () => {
    const client = await seasoned("slow_client");
    const hand = await seasoned("slow_hand");
    await teach(client, "slippery");
    const id = ((await postContract(client, { kind: "sparring", count: 1, days: 1, price: { kind: "skill", skill: "slippery" } })) as { id: string }).id;
    await takeContract(hand, id);
    await h.sql(`update contracts set due_at = now() - interval '1 hour' where id = $1`, [id]);
    await fightBetween(client, hand);
    expect((await deliverContract(hand, id)).ok).toBe(false);
    expect((await contract(id)).status).toBe("expired");
  });
});

describe("posting rules", () => {
  it("only jobs from the list, a real price, a named hand only if they exist, 3 at a time", async () => {
    const client = await seasoned("poster");
    await teach(client, "iron_guard");
    const price = { kind: "skill" as const, skill: "iron_guard" };
    expect((await postContract(client, { kind: "beat_someone", count: 1, days: 1, price })).ok).toBe(false);
    expect((await postContract(client, { kind: "sparring", count: 1, days: 1, price: { kind: "skill", skill: "finisher" } })).ok).toBe(false);
    expect((await postContract(client, { kind: "sparring", count: 1, days: 1, price, namedHandle: "nobody_here" })).ok).toBe(false);
    for (let i = 0; i < 3; i++) expect((await postContract(client, { kind: "study", count: 1, days: 1, price })).ok).toBe(true);
    expect((await postContract(client, { kind: "study", count: 1, days: 1, price })).ok).toBe(false);
  });

  it("a job offered to one fighter can't be taken by another", async () => {
    const client = await seasoned("picky");
    const chosen = await seasoned("chosen");
    const other = await seasoned("other_one");
    await teach(client, "heavy_hands");
    const id = ((await postContract(client, { kind: "sparring", count: 1, days: 1, price: { kind: "skill", skill: "heavy_hands" }, namedHandle: "chosen" })) as { id: string }).id;
    expect((await takeContract(other, id)).ok).toBe(false);
    expect((await takeContract(chosen, id)).ok).toBe(true);
  });

  it("signed-in players can't write contracts directly", async () => {
    const me = await seasoned("direct");
    const res = await h.as(me.id).from("contracts").insert({ client_id: me.id, kind: "sparring", count: 1, days: 1, price_kind: "skill", price_skill: "finisher" });
    expect(res.error).not.toBeNull();
  });
});
