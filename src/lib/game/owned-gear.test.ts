/**
 * Owning and equipping gear (20261217000000_owned_gear.sql + skills.ts).
 * Gear shares the two loadout slots with skills, only the server hands it out,
 * and the database itself refuses a loadout carrying gear the player doesn't own.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import { finishByKo } from "@/test/ring-helpers";
import * as svc from "@/lib/game/fight-service";
import { edgesFor, loadout, whyNot, newBoard } from "@/lib/game/engine";
import { equipSkills, grantHouseGear, grantHouseSkill, ownedGear, usableSkills } from "@/lib/game/skills";
import type { Profile } from "@/lib/types";

let h: Harness;
let me: Profile;
let you: Profile;

const profile = async (id: string) => (await h.sql<Profile>(`select * from profiles where id = $1`, [id]))[0];
const give = (id: string, gear: string) => h.sql(`insert into owned_gear (user_id, gear, source) values ($1, $2, 'admin')`, [id, gear]);
const learn = (id: string, skill: string) => h.sql(`insert into fighter_skills (user_id, skill, source) values ($1, $2, 'house')`, [id, skill]);

beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
  me = await makeFighter(h, "alpha");
  you = await makeFighter(h, "bravo");
});

describe("loadout(): gear and skills compete for the same two slots", () => {
  it("keeps gear instead of dropping it before the slice, in the order stored", () => {
    expect(loadout(["knife", "iron_guard"])).toEqual(["knife", "iron_guard"]);
    expect(loadout(["iron_guard", "knife", "stick"])).toEqual(["iron_guard", "knife"]);
    expect(loadout(["junk", "stick", "stick", "finisher"])).toEqual(["stick", "finisher"]);
  });

  it("gear in the loadout reaches the ring as an edge", () => {
    const b = newBoard(140, 140);
    b.turn = 3; b.a.pos = 2; b.b.pos = 3;
    expect(whyNot(b, "stab", edgesFor(["iron_guard"], null))).toBe("not_equipped");
    expect(whyNot(b, "stab", edgesFor(["knife", "iron_guard"], null))).toBeNull();
  });
});

describe("only the server hands out gear", () => {
  it("anon can't read it; a player reads only their own", async () => {
    await give(me.id, "knife");
    await give(you.id, "stick");
    await expect(h.run({ role: "anon" }, `select * from owned_gear`)).rejects.toThrow();
    const { data } = await h.as(me.id).from("owned_gear").select("*");
    const rows = (data ?? []) as Array<{ gear: string }>;
    expect(rows.map((g) => g.gear)).toEqual(["knife"]);
  });

  it("a signed-in player can't give themselves gear, change it, or take it from someone", async () => {
    await give(you.id, "stick");
    const asMe = { role: "authenticated" as const, uid: me.id };
    await expect(h.run(asMe, `insert into owned_gear (user_id, gear, source) values ($1, 'knife', 'admin')`, [me.id])).rejects.toThrow();
    await expect(h.run(asMe, `update owned_gear set user_id = $1 where user_id = $2`, [me.id, you.id])).rejects.toThrow();
    await expect(h.run(asMe, `delete from owned_gear where user_id = $1`, [you.id])).rejects.toThrow();
    await expect(h.run({ role: "anon" }, `insert into owned_gear (user_id, gear, source) values ($1, 'knife', 'admin')`, [me.id])).rejects.toThrow();
    expect(await ownedGear(me.id)).toEqual([]);
    expect((await ownedGear(you.id)).map((g) => g.gear)).toEqual(["stick"]);
  });

  it("nor can they write their own loadout straight into profiles", async () => {
    await h.run({ role: "authenticated", uid: me.id }, `update profiles set equipped_skills = array['knife'] where id = $1`, [me.id]).catch(() => null);
    expect((await profile(me.id)).equipped_skills).toEqual([]);
  });
});

describe("equipping gear", () => {
  it("you can't carry a weapon you don't own: the app says no, and so does the database", async () => {
    expect(await equipSkills(me, ["knife"])).toEqual({ ok: false, error: "You don't own the knife." });
    await expect(h.sql(`update profiles set equipped_skills = array['knife'] where id = $1`, [me.id])).rejects.toThrow(/not owned/);
    expect((await profile(me.id)).equipped_skills).toEqual([]);
  });

  it("owning one doesn't let you carry a different one", async () => {
    await give(me.id, "knife");
    expect((await equipSkills(me, ["stick"])).ok).toBe(false);
    await expect(h.sql(`update profiles set equipped_skills = array['knife', 'stick'] where id = $1`, [me.id])).rejects.toThrow(/not owned/);
  });

  it("gear takes a slot: a weapon and a skill fill the loadout, a third thing doesn't fit", async () => {
    await give(me.id, "knife");
    await learn(me.id, "iron_guard");
    await learn(me.id, "finisher");
    expect(await equipSkills(me, ["knife", "iron_guard"])).toEqual({ ok: true });
    expect((await equipSkills(me, ["knife", "iron_guard", "finisher"])).ok).toBe(false);
    await expect(h.sql(`update profiles set equipped_skills = array['knife', 'iron_guard', 'finisher'] where id = $1`, [me.id])).rejects.toThrow();
    expect(await usableSkills(await profile(me.id))).toEqual(["knife", "iron_guard"]);
  });

  it("the fight snapshot carries the gear", async () => {
    await give(me.id, "knife");
    await equipSkills(me, ["knife"]);
    const res = await svc.startPracticeFight(await profile(me.id), "the_wall", "house", 1);
    expect(res.ok).toBe(true);
    const [f] = await h.sql<{ a_skills: string[] }>(`select a_skills from fights where id = $1`, [res.fightId]);
    expect(f.a_skills).toEqual(["knife"]);
  });

  it("losing a piece takes it off your loadout, and only it: your skills stay put", async () => {
    await give(me.id, "knife");
    await learn(me.id, "iron_guard");
    await equipSkills(me, ["knife", "iron_guard"]);
    await h.sql(`delete from owned_gear where user_id = $1 and gear = 'knife'`, [me.id]);
    expect((await profile(me.id)).equipped_skills).toEqual(["iron_guard"]);
    expect((await h.sql(`select skill from fighter_skills where user_id = $1`, [me.id])).map((r) => r.skill)).toEqual(["iron_guard"]);
  });

  it("deleting a player who owns and carries gear still works", async () => {
    await give(me.id, "knife");
    await equipSkills(me, ["knife"]);
    await h.sql(`delete from profiles where id = $1`, [me.id]);
    expect(await h.sql(`select * from owned_gear where user_id = $1`, [me.id])).toEqual([]);
  });
});

describe("house fighters", () => {
  it("carry gear without owning it, and hand it over on your first win, next to their skill", async () => {
    await h.sql(`update profiles set equipped_skills = array['knife', 'iron_guard'] where handle = 'the_wall'`);
    const wall = (await h.sql<Profile>(`select * from profiles where handle = 'the_wall'`))[0];
    expect(await usableSkills(wall)).toEqual(["knife", "iron_guard"]);

    const res = await svc.startPracticeFight(await profile(me.id), "the_wall", "house", 1);
    expect(res.ok).toBe(true);
    await finishByKo(h, res.fightId!, await profile(me.id));
    await h.sql(`select 1`); // outbox runs inline in the harness
    const gear = (await ownedGear(me.id)).map((g) => [g.gear, g.source]);
    const skills = (await h.sql(`select skill from fighter_skills where user_id = $1`, [me.id])).map((r) => r.skill);
    expect(gear).toEqual([["knife", "house"]]);
    expect(skills).toEqual(["iron_guard"]);
  });

  it("grants are once: a second win gives nothing new", async () => {
    await h.sql(`update profiles set equipped_skills = array['knife', 'iron_guard'] where handle = 'the_wall'`);
    const wall = (await h.sql<Profile>(`select * from profiles where handle = 'the_wall'`))[0];
    expect(await grantHouseGear(me.id, wall)).toBe("knife");
    expect(await grantHouseGear(me.id, wall)).toBeNull();
    expect(await grantHouseSkill(me.id, wall)).toBe("iron_guard"); // gear first in the slot doesn't hide the skill
  });
});

describe("the migration proves itself", () => {
  const file = readFileSync(join(__dirname, "..", "..", "..", "supabase", "migrations", "20261217000000_owned_gear.sql"), "utf8");
  const proof = file.slice(file.lastIndexOf("do $$"));

  it("passes on the real schema, with players in it, and changes nothing", async () => {
    await h.db.exec(proof);
    expect((await profile(me.id)).equipped_skills).toEqual([]);
  });

  it("raises, and rolls back its test write, if the guard is missing", async () => {
    await h.sql(`drop trigger profiles_equipped_gear_owned on profiles`);
    await expect(h.db.exec(proof)).rejects.toThrow(/could equip a knife/);
    expect((await h.sql<Profile>(`select * from profiles where not is_house`)).every((p) => p.equipped_skills.length === 0)).toBe(true);
  });

  it("raises if players can write gear", async () => {
    await h.sql(`grant insert on owned_gear to authenticated`);
    await expect(h.db.exec(proof)).rejects.toThrow(/authenticated can still insert/);
  });
});
