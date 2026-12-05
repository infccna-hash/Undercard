/**
 * The stable: several fighters per player, bruises on the fighter who took them.
 * The active fighter's state lives on the profile; switch_fighter swaps it with
 * the stable row (20261215000000_stable.sql).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import { finishByKo } from "@/test/ring-helpers";
import * as svc from "@/lib/game/fight-service";
import { ensureStable, listStable, signFighter, stableSlots, switchFighter } from "@/lib/game/stable";
import type { Fight, Profile } from "@/lib/types";

let h: Harness;
let me: Profile;
let you: Profile;

const profile = async (id: string) => (await h.sql<Profile>(`select * from profiles where id = $1`, [id]))[0];
const iso = (v: unknown) => (v instanceof Date ? v : new Date(String(v))).toISOString();

async function winOneHouseFight(who: Profile) {
  const res = await svc.startPracticeFight(who, "the_wall", "house", 1);
  expect(res.ok).toBe(true);
  await finishByKo(h, res.fightId!, who);
  return (await h.sql<Fight>(`select * from fights where id = $1`, [res.fightId]))[0];
}

beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
  me = await makeFighter(h, "alpha");
  you = await makeFighter(h, "bravo");
});

describe("setting up the stable", () => {
  it("a player's first fighter keeps their bruises and healing clock: signing is never a free heal", async () => {
    const at = new Date(Date.now() - 3 * 3600_000).toISOString();
    await h.sql(`update profiles set bruises = 4, bruises_at = $1 where id = $2`, [at, me.id]);
    await ensureStable(await profile(me.id));
    const p = await profile(me.id);
    expect(p.active_fighter_id).toBeTruthy();
    expect(p.bruises).toBe(4);
    expect(iso(p.bruises_at)).toBe(at);
    const [f] = await listStable(p);
    expect([f.active, f.bruises, iso(f.bruises_at)]).toEqual([true, 4, at]);
  });

  it("one slot to start, a second after the first Basement win, no more until recruits exist", async () => {
    await ensureStable(await profile(me.id));
    expect(await stableSlots(me)).toBe(1);
    expect(await signFighter(await profile(me.id), { name: "Second", face: 2, style: null })).toEqual({ ok: false, error: "full" });
    await winOneHouseFight(await profile(me.id));
    expect(await stableSlots(me)).toBe(2);
    expect((await signFighter(await profile(me.id), { name: "Second", face: 2, style: "brawler" })).ok).toBe(true);
    expect(await signFighter(await profile(me.id), { name: "Third", face: 3, style: null })).toEqual({ ok: false, error: "full" });
  });

  it("names, faces and styles are checked", async () => {
    await ensureStable(await profile(me.id));
    const p = await profile(me.id);
    expect(await signFighter(p, { name: "x", face: 1, style: null })).toEqual({ ok: false, error: "name" });
    expect(await signFighter(p, { name: "<b>hi</b>", face: 1, style: null })).toEqual({ ok: false, error: "name" });
    expect(await signFighter(p, { name: "Fine Name", face: 12, style: null })).toEqual({ ok: false, error: "face" });
    expect(await signFighter(p, { name: "Fine Name", face: 1, style: "ninja" })).toEqual({ ok: false, error: "style" });
  });
});

describe("rotating fighters", () => {
  async function twoFighters() {
    await ensureStable(await profile(me.id));
    await winOneHouseFight(await profile(me.id));
    const at = new Date(Date.now() - 5 * 3600_000).toISOString();
    await h.sql(`update profiles set bruises = 6, bruises_at = $1 where id = $2`, [at, me.id]); // the first fighter took a beating
    const second = await signFighter(await profile(me.id), { name: "Fresh Legs", face: 5, style: "outfighter" });
    if (!second.ok) throw new Error(second.error);
    return { firstId: (await profile(me.id)).active_fighter_id!, secondId: second.id, at };
  }

  it("switching sends in a fresh fighter, and the beaten one keeps every bruise and keeps healing", async () => {
    const { firstId, secondId, at } = await twoFighters();
    expect(await switchFighter(await profile(me.id), secondId)).toEqual({ ok: true });
    let p = await profile(me.id);
    expect([p.active_fighter_id, p.bruises, p.style, p.avatar_style]).toEqual([secondId, 0, "outfighter", 5]);
    const first = (await listStable(p)).find((f) => f.id === firstId)!;
    expect([first.active, first.bruises, iso(first.bruises_at)]).toEqual([false, 6, at]);

    expect(await switchFighter(p, firstId)).toEqual({ ok: true });
    p = await profile(me.id);
    expect([p.active_fighter_id, p.bruises, iso(p.bruises_at)]).toEqual([firstId, 6, at]);
  });

  it("no switching while a fight is open, so a result can't bruise the wrong fighter", async () => {
    const { secondId } = await twoFighters();
    const c = await svc.createChallenge(await profile(me.id), you.handle);
    expect(c.ok).toBe(true);
    expect(await switchFighter(await profile(me.id), secondId)).toEqual({ ok: false, error: "busy" });
    expect((await profile(me.id)).bruises).toBe(6);
  });

  it("you can't send in someone else's fighter", async () => {
    await twoFighters();
    await ensureStable(await profile(you.id));
    const theirs = (await profile(you.id)).active_fighter_id!;
    expect(await switchFighter(await profile(me.id), theirs)).toEqual({ ok: false, error: "missing" });
  });

  it("a fight records which fighter was sent in, and the bruises land on that fighter", async () => {
    const { secondId } = await twoFighters();
    await switchFighter(await profile(me.id), secondId);
    await ensureStable(await profile(you.id));
    const c = await svc.createChallenge(await profile(me.id), you.handle);
    expect((await svc.acceptChallenge(await profile(you.id), c.fightId!)).ok).toBe(true);
    await finishByKo(h, c.fightId!, await profile(you.id)); // the second fighter loses
    const f = (await h.sql<Fight>(`select * from fights where id = $1`, [c.fightId]))[0];
    expect(f.a_fighter_id).toBe(secondId);
    expect(f.b_fighter_id).toBe((await profile(you.id)).active_fighter_id);
    expect((await profile(me.id)).bruises).toBe(2); // a live loss: 2, on the fighter who fought
    const first = (await listStable(await profile(me.id))).find((x) => x.id !== secondId)!;
    expect(first.bruises).toBe(6); // the rested fighter untouched
  });
});

describe("the database side", () => {
  it("a signed-in player can't call the stable functions or write fighters directly", async () => {
    await ensureStable(await profile(me.id));
    const mine = (await profile(me.id)).active_fighter_id!;
    expect((await h.as(me.id).rpc("switch_fighter", { p_user: me.id, p_fighter: mine })).error).not.toBeNull();
    expect((await h.as(me.id).rpc("sign_fighter", { p_user: me.id, p_name: "Sneaky", p_face: 1, p_style: null, p_max: 5 })).error).not.toBeNull();
    await h.as(me.id).from("stable_fighters").update({ bruises: 0 }).eq("id", mine);
    await h.as(me.id).from("stable_fighters").insert({ owner_id: me.id, name: "Ghost Five" });
    expect((await h.sql(`select * from stable_fighters where owner_id = $1`, [me.id])).length).toBe(1);
  });
});
