import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isStyle } from "@/lib/game/ring";
import type { Profile, StableFighter } from "@/lib/types";

/**
 * The stable: up to five fighters per player. Bruises belong to the fighter who
 * took them. The ACTIVE fighter's bruises, face and style live on the profile,
 * so every existing rule keeps reading them there; switch_fighter() swaps them
 * with the stable row (20261215000000_stable.sql).
 */

export const MAX_STABLE = 5;
export const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} '.-]{0,22}[\p{L}\p{N}.]$/u;

export type StableError = "name" | "face" | "style" | "full" | "busy" | "missing" | "failed";

/** One fighter as the stable screen shows it: the active one's live values come from the profile. */
export interface StableEntry extends StableFighter {
  active: boolean;
}

/** How many fighters this player may run: one, plus one after their first Basement win. Recruits come later. */
export async function stableSlots(user: Pick<Profile, "id">): Promise<number> {
  const { count } = await createAdminClient()
    .from("fights")
    .select("id", { count: "exact", head: true })
    .eq("challenger_id", user.id)
    .eq("mode", "house")
    .eq("status", "finished")
    .eq("winner_id", user.id);
  return Math.min(MAX_STABLE, 1 + ((count ?? 0) > 0 ? 1 : 0));
}

/** The player's fighters, oldest first, the active one carrying the profile's live state. */
export async function listStable(user: Profile): Promise<StableEntry[]> {
  const { data } = await createAdminClient()
    .from("stable_fighters")
    .select("*")
    .eq("owner_id", user.id)
    .is("retired_at", null)
    .order("created_at");
  return ((data ?? []) as StableFighter[]).map((f) =>
    f.id === user.active_fighter_id
      ? { ...f, active: true, bruises: user.bruises, bruises_at: user.bruises_at, avatar_style: user.avatar_style ?? f.avatar_style, style: user.style ?? null }
      : { ...f, active: false },
  );
}

const value = (data: unknown) => (Array.isArray(data) ? Object.values((data[0] ?? {}) as Record<string, unknown>)[0] : data);

/** Sign a fighter. The first one a player signs becomes active. */
export async function signFighter(
  user: Profile,
  input: { name: string; face: number; style: string | null },
): Promise<{ ok: true; id: string } | { ok: false; error: StableError }> {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!NAME_RE.test(name)) return { ok: false, error: "name" };
  if (!Number.isInteger(input.face) || input.face < 0 || input.face > 11) return { ok: false, error: "face" };
  if (input.style !== null && !isStyle(input.style)) return { ok: false, error: "style" };
  const slots = await stableSlots(user);
  const { data, error } = await createAdminClient().rpc("sign_fighter", {
    p_user: user.id, p_name: name, p_face: input.face, p_style: input.style, p_max: slots,
  });
  if (error) return { ok: false, error: "failed" };
  const id = value(data);
  return typeof id === "string" ? { ok: true, id } : { ok: false, error: "full" };
}

/** A player with no stable yet (signed up after the migration) gets their current fighter as #1. */
export async function ensureStable(user: Profile): Promise<void> {
  if (user.active_fighter_id || user.is_house) return;
  const name = (user.display_name ?? "").trim();
  await signFighter(user, {
    name: NAME_RE.test(name) ? name : user.handle,
    face: user.avatar_style ?? 0,
    style: user.style && isStyle(user.style) ? user.style : null,
  });
}

/** Send another fighter in. Refused while the player has an open fight. */
export async function switchFighter(user: Profile, fighterId: string): Promise<{ ok: true } | { ok: false; error: StableError }> {
  const { data, error } = await createAdminClient().rpc("switch_fighter", { p_user: user.id, p_fighter: fighterId });
  if (error) return { ok: false, error: "failed" };
  const r = value(data);
  if (r === "switched" || r === "same") return { ok: true };
  if (r === "busy") return { ok: false, error: "busy" };
  return { ok: false, error: "missing" };
}
