import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";
import { SKILL_INFO, isSkill } from "./engine";
import { myFiles, shareIntel } from "./intel";
import { coolingDown, ownedSkills, teachSkill } from "./skills";

/**
 * Gifts and trades. Something to give is intel on a fighter, or a skill to teach.
 * A gift (nothing wanted back) settles at once. A trade waits for the other
 * fighter to accept, and both sides are checked again at that moment.
 */

export interface Offer {
  id: string;
  from_id: string;
  to_id: string;
  give_kind: "intel" | "skill";
  give_target: string | null;
  give_skill: string | null;
  want_kind: "intel" | "skill" | null;
  want_target: string | null;
  want_skill: string | null;
  status: "pending" | "accepted" | "declined" | "cancelled" | "failed";
  note: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface Side { kind: "intel" | "skill"; target?: string; skill?: string }
type Result = { ok: true; settled?: boolean } | { ok: false; error: string };

export const PENDING_OFFER_LIMIT = 10;

/** Whether one fighter can hand this to another right now; null if they can. Shared with contracts. */
export async function canGive(giverId: string, receiverId: string, s: Side): Promise<string | null> {
  if (s.kind === "intel") {
    if (!s.target) return "Pick whose file.";
    if (s.target === receiverId) return "You can't hand someone their own file.";
    const [file] = await myFiles(giverId, s.target);
    return file ? null : "No fresh file on that fighter. It needs a fight within the last 14 days.";
  }
  if (!isSkill(s.skill)) return "Pick a skill.";
  const [mine, theirs] = await Promise.all([ownedSkills(giverId), ownedSkills(receiverId)]);
  const own = mine.find((x) => x.skill === s.skill);
  if (!own) return `${SKILL_INFO[s.skill].label} isn't a skill you know.`;
  if (coolingDown(own)) return `${SKILL_INFO[s.skill].label} is cooling down from the last lesson.`;
  if (theirs.some((x) => x.skill === s.skill)) return `They already know ${SKILL_INFO[s.skill].label}.`;
  return null;
}

/** Hands a file or a lesson over. Shared with contracts. */
export async function deliver(giverId: string, receiverId: string, s: Side) {
  return s.kind === "intel"
    ? shareIntel({ id: giverId }, receiverId, s.target!)
    : teachSkill(giverId, receiverId, s.skill!);
}

export async function makeOffer(from: Profile, toHandle: string, give: Side, want: Side | null, note?: string): Promise<Result> {
  const db = createAdminClient();
  const h = toHandle.trim().toLowerCase().replace(/^@/, "");
  const { data: to } = await db.from("profiles").select("*").eq("handle", h).maybeSingle<Profile>();
  if (!to || to.is_house) return { ok: false, error: `No fighter goes by @${h}.` };
  if (to.id === from.id) return { ok: false, error: "That's you." };

  const problem = await canGive(from.id, to.id, give);
  if (problem) return { ok: false, error: problem };
  if (want) {
    const theirs = await canGive(to.id, from.id, want);
    if (theirs) return { ok: false, error: `They can't give that: ${theirs.charAt(0).toLowerCase()}${theirs.slice(1)}` };
  }

  const { data: open } = await db.from("offers").select("id").eq("from_id", from.id).eq("status", "pending");
  if (want && (open ?? []).length >= PENDING_OFFER_LIMIT) {
    return { ok: false, error: `You have ${PENDING_OFFER_LIMIT} trades waiting. Cancel one first.` };
  }

  const row = {
    from_id: from.id,
    to_id: to.id,
    give_kind: give.kind,
    give_target: give.kind === "intel" ? give.target : null,
    give_skill: give.kind === "skill" ? give.skill : null,
    want_kind: want?.kind ?? null,
    want_target: want?.kind === "intel" ? want.target : null,
    want_skill: want?.kind === "skill" ? want.skill : null,
    note: note?.trim().slice(0, 140) || null,
    status: want ? "pending" : "accepted",
    resolved_at: want ? null : new Date().toISOString(),
  };
  const { error } = await db.from("offers").insert(row);
  if (error) return { ok: false, error: "Couldn't make the offer. Try again." };

  if (!want) {
    const res = await deliver(from.id, to.id, give);
    return res.ok ? { ok: true, settled: true } : res;
  }
  return { ok: true, settled: false };
}

export async function respondToOffer(user: Profile, offerId: string, accept: boolean): Promise<Result> {
  const db = createAdminClient();
  const { data: o } = await db.from("offers").select("*").eq("id", offerId).maybeSingle<Offer>();
  if (!o || o.to_id !== user.id) return { ok: false, error: "That offer isn't for you." };
  if (o.status !== "pending") return { ok: false, error: "That offer is already settled." };

  if (!accept) {
    await db.from("offers").update({ status: "declined", resolved_at: new Date().toISOString() }).eq("id", o.id).eq("status", "pending");
    return { ok: true };
  }

  const give: Side = o.give_kind === "intel" ? { kind: "intel", target: o.give_target! } : { kind: "skill", skill: o.give_skill! };
  const want: Side | null = o.want_kind
    ? o.want_kind === "intel" ? { kind: "intel", target: o.want_target! } : { kind: "skill", skill: o.want_skill! }
    : null;

  // Both sides must still hold up right now.
  const p1 = await canGive(o.from_id, o.to_id, give);
  const p2 = want ? await canGive(o.to_id, o.from_id, want) : null;
  if (p1 || p2) {
    await db.from("offers").update({ status: "failed", resolved_at: new Date().toISOString(), note: p1 ?? p2 }).eq("id", o.id);
    return { ok: false, error: `The deal fell through: ${(p1 ?? p2)!}` };
  }

  // Claim the offer first so a double click can't settle it twice.
  const { data: claimed } = await db
    .from("offers")
    .update({ status: "accepted", resolved_at: new Date().toISOString() })
    .eq("id", o.id)
    .eq("status", "pending")
    .select("id");
  if (!claimed?.length) return { ok: false, error: "That offer is already settled." };

  const r1 = await deliver(o.from_id, o.to_id, give);
  const r2 = want ? await deliver(o.to_id, o.from_id, want) : ({ ok: true } as const);
  if (!r1.ok || !r2.ok) return { ok: false, error: "Part of the deal didn't go through. Check your intel and skills." };
  return { ok: true, settled: true };
}

export async function cancelOffer(user: Profile, offerId: string): Promise<Result> {
  const { data } = await createAdminClient()
    .from("offers")
    .update({ status: "cancelled", resolved_at: new Date().toISOString() })
    .eq("id", offerId)
    .eq("from_id", user.id)
    .eq("status", "pending")
    .select("id");
  return data?.length ? { ok: true } : { ok: false, error: "That offer is already settled." };
}
