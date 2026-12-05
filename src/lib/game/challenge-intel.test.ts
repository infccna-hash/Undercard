/**
 * Challenge-screen intel: the called-out fighter sees what the challenger would
 * bring. It must be exactly what the fight snapshots on accept, or it's a lie.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import * as svc from "@/lib/game/fight-service";
import { usableSkills } from "@/lib/game/skills";
import { blurbFor, labelFor } from "@/components/street-ui";
import type { Profile } from "@/lib/types";

let h: Harness;
let a: Profile;
let b: Profile;
const profile = async (id: string) => (await h.sql<Profile>(`select * from profiles where id = $1`, [id]))[0];

beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
  a = await makeFighter(h, "caller");
  b = await makeFighter(h, "called");
});

describe("intel on the challenge screen", () => {
  it("matches what the fight locks in on accept, cooling-down skills left out", async () => {
    await h.sql(`insert into fighter_skills (user_id, skill, source) values ($1, 'iron_guard', 'house'), ($1, 'finisher', 'house')`, [a.id]);
    await h.sql(`update fighter_skills set cooldown_until = now() + interval '1 hour' where user_id = $1 and skill = 'finisher'`, [a.id]);
    await h.sql(`update profiles set equipped_skills = array['iron_guard', 'finisher'] where id = $1`, [a.id]);
    const c = await svc.createChallenge(await profile(a.id), b.handle);
    expect(c.ok).toBe(true);

    const intel = await usableSkills(await profile(a.id)); // what the page shows b
    expect(intel).toEqual(["iron_guard"]);
    expect((await svc.acceptChallenge(await profile(b.id), c.fightId!)).ok).toBe(true);
    const [f] = await h.sql<{ a_skills: string[] }>(`select a_skills from fights where id = $1`, [c.fightId]);
    expect(f.a_skills).toEqual(intel);
  });

  it("shows the challenger's gear too, and it's what the fight locks in", async () => {
    await h.sql(`insert into owned_gear (user_id, gear, source) values ($1, 'knife', 'admin')`, [a.id]);
    await h.sql(`insert into fighter_skills (user_id, skill, source) values ($1, 'iron_guard', 'house')`, [a.id]);
    await h.sql(`update profiles set equipped_skills = array['knife', 'iron_guard'] where id = $1`, [a.id]);
    const c = await svc.createChallenge(await profile(a.id), b.handle);
    const intel = await usableSkills(await profile(a.id));
    expect(intel).toEqual(["knife", "iron_guard"]);
    expect((await svc.acceptChallenge(await profile(b.id), c.fightId!)).ok).toBe(true);
    const [f] = await h.sql<{ a_skills: string[] }>(`select a_skills from fights where id = $1`, [c.fightId]);
    expect(f.a_skills).toEqual(intel);
  });

  it("any signed-in player can already read another's loadout: no new policy needed", async () => {
    await h.sql(`update profiles set equipped_skills = array['iron_guard'] where id = $1`, [a.id]);
    const { data } = await h.as(b.id).from("profiles").select("equipped_skills").eq("id", a.id);
    expect((data as Array<{ equipped_skills: string[] }>)[0].equipped_skills).toEqual(["iron_guard"]);
  });
});

describe("labelFor", () => {
  it("names skills and gear, and shows an unknown key as itself instead of breaking", () => {
    expect(labelFor("iron_guard")).not.toBe("iron_guard");
    expect(blurbFor("iron_guard")).not.toBe("");
    expect(labelFor("knife")).toBe("Knife");
    expect(blurbFor("sand_pocket")).not.toBe("");
    expect(labelFor("mystery")).toBe("mystery");
    expect(blurbFor("mystery")).toBe("");
  });
});
