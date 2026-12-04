/**
 * The racks: 24 pieces, each taken once, by the first fighter to win it.
 * The claim happens inside settle_turn() (20261211000000_rack_claim.sql), so it
 * moves with the result or not at all.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import { finishByKo } from "@/test/ring-helpers";
import * as svc from "@/lib/game/fight-service";
import { heldBy, pieceState, rackDrop, rackOf, winnable } from "@/lib/game/racks";
import type { Fight, Item, Profile } from "@/lib/types";

let h: Harness;
let me: Profile;
let you: Profile;

const item = async (slug: string) => (await h.sql<Item>(`select * from items where slug = $1`, [slug]))[0];
const fight = async (id: string) => (await h.sql<Fight>(`select * from fights where id = $1`, [id]))[0];
/** supabase-js returns a scalar function's value as is; the harness returns it as a row. */
const value = (data: unknown) => (Array.isArray(data) ? Object.values(data[0] as Record<string, unknown>)[0] : data);
const allItems = async () => h.sql<Item>(`select * from items order by fighter_handle, tier`);

async function winHouse(who: Profile, handle: string, tier = 1) {
  const res = await svc.startPracticeFight(who, handle, "house", tier);
  expect(res.ok, res.ok ? "" : (res as { error?: string }).error).toBe(true);
  await finishByKo(h, res.fightId!, who);
  const f = await fight(res.fightId!);
  expect(f.status).toBe("finished");
  expect(f.winner_id).toBe(who.id);
  return f;
}

/** A house fight row put straight in the database, ready for settle_turn. */
async function rawHouseFight(who: Profile, houseHandle: string, tier: number) {
  const [{ id }] = await h.sql<{ id: string }>(
    `insert into fights (challenger_id, opponent_id, mode, status, tier, current_round)
     select $1, p.id, 'house', 'active', $3, 1 from profiles p where p.handle = $2 returning id`,
    [who.id, houseHandle, tier],
  );
  return id;
}
const settleRaw = (fightId: string, finish: Record<string, unknown>) =>
  h.admin().rpc("settle_turn", {
    p: { fight_id: fightId, expected_round: 1, finish: { end_reason: "knockout", respect_delta_a: 0, respect_delta_b: 0, stats: [], ...finish } },
  });

beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
  me = await makeFighter(h, "alpha");
  you = await makeFighter(h, "bravo");
});

describe("claim_item", () => {
  it("24 pieces, 8 fighters x 3 tiers, all unowned to start", async () => {
    const items = await allItems();
    expect(items).toHaveLength(24);
    expect(new Set(items.map((i) => i.fighter_handle)).size).toBe(8);
    expect(items.every((i) => i.owner_id === null)).toBe(true);
    expect(items.some((i) => i.fighter_handle === "the_keeper")).toBe(false);
  });

  it("a second claim on the same handle and tier returns NULL: one slug, one NULL, first owner kept", async () => {
    const first = await h.admin().rpc("claim_item", { p_handle: "the_wall", p_tier: 2, p_owner: me.id, p_fight: null });
    const second = await h.admin().rpc("claim_item", { p_handle: "the_wall", p_tier: 2, p_owner: you.id, p_fight: null });
    expect(first.error).toBeNull();
    expect(second.error).toBeNull();
    expect([value(first.data), value(second.data)]).toEqual(["wall-plate", null]);
    expect((await item("wall-plate")).owner_id).toBe(me.id);
  });

  it("the same fighter claiming again also gets NULL; nothing re-drops", async () => {
    await h.admin().rpc("claim_item", { p_handle: "haymaker", p_tier: 1, p_owner: me.id, p_fight: null });
    const again = await h.admin().rpc("claim_item", { p_handle: "HAYMAKER", p_tier: 1, p_owner: me.id, p_fight: null });
    expect(value(again.data)).toBeNull();
    expect((await h.sql(`select * from items where owner_id = $1`, [me.id]))).toHaveLength(1);
  });

  it("a signed-in fighter can't call claim_item or write to items", async () => {
    expect((await h.as(me.id).rpc("claim_item", { p_handle: "the_wall", p_tier: 1, p_owner: me.id, p_fight: null })).error).not.toBeNull();
    await h.as(me.id).from("items").update({ owner_id: me.id }).eq("slug", "wall-tape");
    expect((await item("wall-tape")).owner_id).toBeNull();
    const grants = await h.sql(
      `select grantee from information_schema.routine_privileges
       where routine_name = 'claim_item' and privilege_type = 'EXECUTE' and grantee in ('anon', 'authenticated', 'PUBLIC')`,
    );
    expect(grants).toEqual([]);
  });
});

describe("settle_turn takes the piece with the result", () => {
  it("beating a house fighter takes his piece at that tier and records it on the fight", async () => {
    const f = await winHouse(me, "the_wall", 1);
    expect(f.claimed_item).toBe("wall-tape");
    const it = await item("wall-tape");
    expect(it.owner_id).toBe(me.id);
    expect(it.fight_id).toBe(f.id);
    expect(it.earned_at).not.toBeNull();
    expect(rackDrop(f, it, me.id)).toEqual({ kind: "won", item: it });
    const [ev] = await h.sql<{ payload: { claimed_item: string | null } }>(
      `select payload from events where kind = 'fight_finished' and fight_id = $1`, [f.id]);
    expect(ev.payload.claimed_item).toBe("wall-tape");
  });

  it("the second fighter to win the same tier gets nothing, and the screen says who got there first", async () => {
    await winHouse(me, "the_wall", 1);
    const f = await winHouse(you, "the_wall", 1);
    expect(f.claimed_item).toBeNull();
    const it = await item("wall-tape");
    expect(it.owner_id).toBe(me.id);
    expect(rackDrop(f, it, you.id)).toEqual({ kind: "taken", item: it, holderId: me.id });
  });

  it("winning the same tier again says you already hold it, not that somebody beat you to it", async () => {
    await winHouse(me, "the_wall", 1);
    const f = await winHouse(me, "the_wall", 1);
    expect(f.claimed_item).toBeNull();
    expect(rackDrop(f, await item("wall-tape"), me.id)?.kind).toBe("already");
  });

  it("a failed settle claims nothing; the retried turn takes the piece and calls it won (UC-02)", async () => {
    const res = await svc.startPracticeFight(me, "the_wall", "house", 1);
    h.faults.push({ table: "settle_turn", op: "rpc" });
    await expect(finishByKo(h, res.fightId!, me)).resolves.toBeUndefined();
    let f = await fight(res.fightId!);
    if (f.status === "finished") throw new Error("the fault didn't hit settle_turn");
    expect((await item("wall-tape")).owner_id).toBeNull();

    // the move is still recorded, so the turn simply plays again
    await svc.resolveIfReady(res.fightId!);
    f = await fight(res.fightId!);
    expect(f.status).toBe("finished");
    expect(f.claimed_item).toBe("wall-tape");
    expect(rackDrop(f, await item("wall-tape"), me.id)?.kind).toBe("won");
  });

  it("a settle that lost the expected_round guard claims nothing", async () => {
    const id = await rawHouseFight(me, "haymaker", 3);
    const res = await h.admin().rpc("settle_turn", { p: { fight_id: id, expected_round: 7, finish: { winner_id: me.id, stats: [] } } });
    expect(value(res.data)).toBe(false);
    expect((await item("haymaker-signed")).owner_id).toBeNull();
  });

  it("losing to a house fighter takes nothing, and a claimed_item in the payload is ignored", async () => {
    const houseId = (await h.sql<{ id: string }>(`select id from profiles where handle = 'the_liar'`))[0].id;
    const id = await rawHouseFight(me, "the_liar", 2);
    expect(value((await settleRaw(id, { winner_id: houseId, claimed_item: "liar-ledger" })).data)).toBe(true);
    expect((await fight(id)).claimed_item).toBeNull();
    expect((await item("liar-ledger")).owner_id).toBeNull();
  });

  it("a live fight never touches the racks, whatever the payload says", async () => {
    const c = await svc.createChallenge(me, you.handle);
    expect((await svc.acceptChallenge(you, c.fightId!)).ok).toBe(true);
    await finishByKo(h, c.fightId!, me);
    expect((await fight(c.fightId!)).claimed_item).toBeNull();
    expect((await allItems()).every((i) => i.owner_id === null)).toBe(true);
  });

  it("the championship has no piece: the Keeper's tier 4 takes nothing and says nothing", async () => {
    const id = await rawHouseFight(me, "the_keeper", 4);
    expect(value((await settleRaw(id, { winner_id: me.id })).data)).toBe(true);
    const f = await fight(id);
    expect(f.claimed_item).toBeNull();
    expect((await allItems()).every((i) => i.owner_id === null)).toBe(true);
    expect(rackDrop(f, null, me.id)).toBeNull();
  });
});

describe("a deleted holder doesn't put the piece back (earned_at lock)", () => {
  async function claimThenDelete() {
    const f = await winHouse(you, "the_wall", 1);
    await h.sql(`delete from profiles where id = $1`, [you.id]);
    const it = await item("wall-tape");
    expect(it.owner_id).toBeNull(); // on delete set null
    expect(it.earned_at).not.toBeNull();
    return f;
  }

  it("claim_item won't hand it out again", async () => {
    await claimThenDelete();
    const again = await h.admin().rpc("claim_item", { p_handle: "the_wall", p_tier: 1, p_owner: me.id, p_fight: null });
    expect(value(again.data)).toBeNull();
    expect((await item("wall-tape")).owner_id).toBeNull();
  });

  it("winning that tier afterwards takes nothing, and the result still says somebody got there first", async () => {
    await claimThenDelete();
    const f = await winHouse(me, "the_wall", 1);
    expect(f.claimed_item).toBeNull();
    const it = await item("wall-tape");
    expect(it.owner_id).toBeNull();
    expect(rackDrop(f, it, me.id)).toEqual({ kind: "taken", item: it, holderId: null });
  });

  it("the Basement shows it as retired, never winnable", async () => {
    await claimThenDelete();
    const rack = rackOf(await allItems(), "the_wall");
    expect(pieceState(rack[0], me.id)).toBe("retired");
    expect(winnable(rack).map((i) => i.tier)).toEqual([2, 3]);
  });
});

describe("what the screens show", () => {
  it("a piece somebody holds is never offered as winnable in the Basement", async () => {
    await h.admin().rpc("claim_item", { p_handle: "the_wall", p_tier: 1, p_owner: you.id, p_fight: null });
    await h.admin().rpc("claim_item", { p_handle: "the_wall", p_tier: 3, p_owner: me.id, p_fight: null });
    // what /gym reads, as the signed-in fighter
    const { data } = await h.as(me.id).from("items").select("*").order("tier");
    const rack = rackOf(data as Item[], "the_wall");
    expect(rack.map((i) => i.tier)).toEqual([1, 2, 3]);
    expect(rack.map((i) => pieceState(i, me.id))).toEqual(["held", "free", "mine"]);
    expect(winnable(rack).map((i) => i.slug)).toEqual(["wall-plate"]);
    for (const i of rack) if (i.owner_id) expect(pieceState(i, me.id)).not.toBe("free");
  });

  it("the dashboard strip lists your pieces newest first, and nobody else's", async () => {
    await winHouse(me, "the_wall", 1);
    await h.sql(`update items set earned_at = now() - interval '1 day' where slug = 'wall-tape'`);
    await winHouse(me, "haymaker", 1);
    await h.admin().rpc("claim_item", { p_handle: "the_liar", p_tier: 1, p_owner: you.id, p_fight: null });
    expect(heldBy(await allItems(), me.id).map((i) => i.slug)).toEqual(["haymaker-glove", "wall-tape"]);
    expect(heldBy(await allItems(), "nobody")).toEqual([]);
  });
});
