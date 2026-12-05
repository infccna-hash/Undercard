import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";
import { EQUIP_INFO, MAX_EQUIPPED, SKILL_INFO, isEquip, isGear, isSkill, loadout, type Equip, type Gear, type Skill } from "./engine";

/**
 * Owning, equipping and teaching skills.
 * A fight snapshots each side's usable skills when it starts (fights.a_skills / b_skills),
 * so changing your loadout mid-fight changes nothing.
 */

export interface OwnedSkill {
  user_id: string;
  skill: Skill;
  source: "house" | "taught";
  taught_by: string | null;
  acquired_at: string;
  cooldown_until: string | null;
}

export const TEACH_COOLDOWN_HOURS = 24;

type Result = { ok: true } | { ok: false; error: string };

export interface OwnedGear {
  user_id: string;
  gear: Gear;
  source: "house" | "admin";
  acquired_at: string;
}

export async function ownedGear(userId: string): Promise<OwnedGear[]> {
  const { data } = await createAdminClient().from("owned_gear").select("*").eq("user_id", userId);
  return ((data ?? []) as OwnedGear[]).filter((g) => isGear(g.gear));
}

export async function ownedSkills(userId: string): Promise<OwnedSkill[]> {
  const { data } = await createAdminClient().from("fighter_skills").select("*").eq("user_id", userId);
  return ((data ?? []) as OwnedSkill[]).filter((s) => isSkill(s.skill));
}

export const coolingDown = (s: OwnedSkill, now = Date.now()) =>
  Boolean(s.cooldown_until && new Date(s.cooldown_until).getTime() > now);

/** The skills and gear this fighter brings into a fight that starts now. */
export async function usableSkills(p: Profile): Promise<Equip[]> {
  if (p.is_house) return loadout(p.equipped_skills);
  const [skills, gear] = await Promise.all([ownedSkills(p.id), ownedGear(p.id)]);
  const ready = new Set<string>([
    ...skills.filter((s) => !coolingDown(s)).map((s) => s.skill),
    ...gear.map((g) => g.gear),
  ]);
  return loadout(p.equipped_skills).filter((e) => ready.has(e));
}

/** Gear and skills share the same two slots. Everything picked must be owned. */
export async function equipSkills(user: Profile, wanted: string[]): Promise<Result> {
  const pick = [...new Set(wanted)];
  if (pick.length > MAX_EQUIPPED) return { ok: false, error: `You can carry ${MAX_EQUIPPED} things at a time.` };
  if (!pick.every(isEquip)) return { ok: false, error: "Unknown skill or gear." };
  const [skills, gear] = await Promise.all([ownedSkills(user.id), ownedGear(user.id)]);
  const owned = new Set<string>([...skills.map((s) => s.skill), ...gear.map((g) => g.gear)]);
  const missing = pick.find((e) => !owned.has(e));
  if (missing) {
    return { ok: false, error: isGear(missing) ? `You don't own the ${EQUIP_INFO[missing].label.toLowerCase()}.` : `You haven't learned ${EQUIP_INFO[missing].label} yet.` };
  }
  // The database refuses unowned gear too (20261217000000_owned_gear.sql); report it, don't swallow it.
  const { error } = await createAdminClient().from("profiles").update({ equipped_skills: pick }).eq("id", user.id);
  if (error) return { ok: false, error: "Couldn't save that loadout." };
  return { ok: true };
}

/** First win against a house fighter teaches you their skill. Returns the skill if it was new. */
export async function grantHouseSkill(userId: string, house: Profile): Promise<Skill | null> {
  const skill = loadout(house.equipped_skills).find(isSkill);
  if (!skill) return null;
  const { error } = await createAdminClient()
    .from("fighter_skills")
    .insert({ user_id: userId, skill, source: "house" });
  return error ? null : skill;
}

/** First win against a house fighter who carries gear hands it over. Returns the gear if it was new. */
export async function grantHouseGear(userId: string, house: Profile): Promise<Gear | null> {
  const gear = loadout(house.equipped_skills).find(isGear);
  if (!gear) return null;
  const { error } = await createAdminClient()
    .from("owned_gear")
    .insert({ user_id: userId, gear, source: "house" });
  return error ? null : gear;
}

/**
 * Teach: the student learns the skill for good; the teacher's copy cools down
 * for 24 hours (it can't be equipped into fights or taught again meanwhile).
 */
export async function teachSkill(teacherId: string, studentId: string, skill: string): Promise<Result> {
  if (!isSkill(skill)) return { ok: false, error: "Unknown skill." };
  const db = createAdminClient();
  const [{ data: mine }, { data: theirs }] = await Promise.all([
    db.from("fighter_skills").select("*").eq("user_id", teacherId).eq("skill", skill).maybeSingle<OwnedSkill>(),
    db.from("fighter_skills").select("skill").eq("user_id", studentId).eq("skill", skill).maybeSingle(),
  ]);
  if (!mine) return { ok: false, error: `The teacher doesn't know ${SKILL_INFO[skill].label}.` };
  if (coolingDown(mine)) return { ok: false, error: `${SKILL_INFO[skill].label} is still cooling down from the last lesson.` };
  if (theirs) return { ok: false, error: `They already know ${SKILL_INFO[skill].label}.` };

  const until = new Date(Date.now() + TEACH_COOLDOWN_HOURS * 3_600_000).toISOString();
  const { data: claimed } = await db
    .from("fighter_skills")
    .update({ cooldown_until: until })
    .eq("user_id", teacherId)
    .eq("skill", skill)
    .select("skill");
  if (!claimed?.length) return { ok: false, error: "Couldn't start the lesson. Try again." };
  const { error } = await db
    .from("fighter_skills")
    .insert({ user_id: studentId, skill, source: "taught", taught_by: teacherId });
  if (error) {
    await db.from("fighter_skills").update({ cooldown_until: mine.cooldown_until }).eq("user_id", teacherId).eq("skill", skill);
    return { ok: false, error: `They already know ${SKILL_INFO[skill].label}.` };
  }
  return { ok: true };
}
