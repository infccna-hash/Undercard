import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";
import { MOVES, MOVE_INFO, isMove, type Move } from "./engine";
import { GHOST_MIN_SAMPLES, type GhostModel } from "./bots";
import { loadGhostModel } from "./opponents";

/**
 * Rumours are claims, not data. They are built from fixed pieces (a fighter, a
 * claim type, a move) so they stay about fighting and can't carry abuse. A
 * rumour may be a bluff. After 72 hours it's graded against how the subject
 * actually fights, and the author's tipster record updates.
 */

export const CLAIMS = ["opens_with", "answers_with", "loves", "folds_to"] as const;
export type Claim = (typeof CLAIMS)[number];
export const GRADE_AFTER_HOURS = 72;
export const RUMOURS_PER_DAY = 5;

export interface Rumour {
  id: string;
  author_id: string;
  subject_id: string;
  claim: Claim;
  move: Move;
  after_move: Move | null;
  to_id: string | null;
  chapter_id: string | null;
  verdict: "true" | "bluff" | "unknown" | null;
  graded_at: string | null;
  created_at: string;
}

const lc = (m: Move) => MOVE_INFO[m].label.toLowerCase();

export function rumourText(r: Pick<Rumour, "claim" | "move" | "after_move">, subject: string) {
  switch (r.claim) {
    case "opens_with": return `${subject} opens with ${lc(r.move)}.`;
    case "answers_with": return `${subject} answers a ${lc(r.after_move!)} with ${lc(r.move)}.`;
    case "loves": return `${subject} throws ${lc(r.move)} whenever they can.`;
    case "folds_to": return `${subject} backs off after a ${lc(r.move)}.`;
  }
}

const total = (c: Record<Move, number>) => MOVES.reduce((s, m) => s + c[m], 0);

/** Is the claim true of how this fighter actually fights? null when there isn't enough evidence. */
export function gradeClaim(r: Pick<Rumour, "claim" | "move" | "after_move">, model: GhostModel): boolean | null {
  if (model.samples < GHOST_MIN_SAMPLES) return null;
  switch (r.claim) {
    case "opens_with": {
      const n = total(model.opener);
      return n >= 3 ? model.opener[r.move] / n >= 0.4 : null;
    }
    case "answers_with": {
      const c = model.afterOpp[r.after_move!];
      const n = total(c);
      return n >= 3 ? c[r.move] / n >= 0.4 : null;
    }
    case "loves":
      return model.overall[r.move] / total(model.overall) >= 0.3;
    case "folds_to": {
      // True when, after taking this from someone, they mostly step back or cover up.
      const c = model.afterOpp[r.move];
      const n = total(c);
      return n >= 3 ? (c.retreat + c.block) / n >= 0.5 : null;
    }
  }
}

type Result = { ok: true } | { ok: false; error: string };

export async function postRumour(
  author: Profile,
  input: { subjectHandle: string; claim: string; move: string; afterMove?: string; audience: string },
): Promise<Result> {
  const db = createAdminClient();
  if (!(CLAIMS as readonly string[]).includes(input.claim)) return { ok: false, error: "Pick what you're claiming." };
  if (!isMove(input.move)) return { ok: false, error: "Pick a move." };
  const claim = input.claim as Claim;
  if (claim === "answers_with" && !isMove(input.afterMove)) return { ok: false, error: "Pick what they're answering." };

  const handle = input.subjectHandle.trim().toLowerCase().replace(/^@/, "");
  const { data: subject } = await db.from("profiles").select("*").eq("handle", handle).maybeSingle<Profile>();
  if (!subject) return { ok: false, error: `No fighter goes by @${handle}.` };
  if (subject.id === author.id) return { ok: false, error: "Rumours about yourself don't count." };
  if (subject.is_house) return { ok: false, error: "House fighters' habits are no secret. Pick a real fighter." };

  const dayAgo = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const { data: recent } = await db.from("rumours").select("id").eq("author_id", author.id).gt("created_at", dayAgo);
  if ((recent ?? []).length >= RUMOURS_PER_DAY) return { ok: false, error: `You've spread ${RUMOURS_PER_DAY} rumours today. Let them land.` };

  let toId: string | null = null;
  let chapterId: string | null = null;
  if (input.audience === "chapter") {
    const { data: m } = await db.from("chapter_members").select("chapter_id").eq("user_id", author.id).maybeSingle();
    if (!m) return { ok: false, error: "You're not in a chapter. Whisper to one fighter instead." };
    chapterId = m.chapter_id as string;
  } else {
    const h = input.audience.trim().toLowerCase().replace(/^@/, "");
    const { data: to } = await db.from("profiles").select("id, is_house").eq("handle", h).maybeSingle();
    if (!to || to.is_house) return { ok: false, error: `No fighter goes by @${h}.` };
    if (to.id === author.id) return { ok: false, error: "Whisper to someone else." };
    if (to.id === subject.id) return { ok: false, error: "Telling a fighter a rumour about themselves won't help." };
    toId = to.id as string;
  }

  const { error } = await db.from("rumours").insert({
    author_id: author.id,
    subject_id: subject.id,
    claim,
    move: input.move,
    after_move: claim === "answers_with" ? input.afterMove : null,
    to_id: toId,
    chapter_id: chapterId,
  });
  return error ? { ok: false, error: "Couldn't spread that. Try again." } : { ok: true };
}

/** Grades any of these rumours that are old enough and not yet graded. */
export async function gradeDue(rumours: Rumour[]) {
  const db = createAdminClient();
  const cutoff = Date.now() - GRADE_AFTER_HOURS * 3_600_000;
  const due = rumours.filter((r) => !r.verdict && new Date(r.created_at).getTime() <= cutoff);
  const models = new Map<string, GhostModel>();
  for (const r of due) {
    if (!models.has(r.subject_id)) models.set(r.subject_id, await loadGhostModel(r.subject_id));
    const truth = gradeClaim(r, models.get(r.subject_id)!);
    const verdict = truth === null ? "unknown" : truth ? "true" : "bluff";
    await db.from("rumours").update({ verdict, graded_at: new Date().toISOString() }).eq("id", r.id).is("verdict", null);
    r.verdict = verdict;
    r.graded_at = new Date().toISOString();
  }
  return rumours;
}

/** Tipster record: how often each author's graded rumours checked out. */
export async function tipsterRecords(authorIds: string[]) {
  const out = new Map<string, { true: number; bluff: number }>();
  if (!authorIds.length) return out;
  const { data } = await createAdminClient()
    .from("rumours")
    .select("author_id, verdict")
    .in("author_id", [...new Set(authorIds)])
    .in("verdict", ["true", "bluff"]);
  for (const r of data ?? []) {
    const rec = out.get(r.author_id as string) ?? { true: 0, bluff: 0 };
    rec[r.verdict as "true" | "bluff"]++;
    out.set(r.author_id as string, rec);
  }
  return out;
}

/** Rumours the viewer can see (to them, from them, or to their chapter), optionally about one fighter. */
export async function visibleRumours(viewerId: string, subjectId?: string) {
  const db = createAdminClient();
  const { data: m } = await db.from("chapter_members").select("chapter_id").eq("user_id", viewerId).maybeSingle();
  const filters = [`to_id.eq.${viewerId}`, `author_id.eq.${viewerId}`];
  if (m) filters.push(`chapter_id.eq.${m.chapter_id}`);
  let q = db.from("rumours").select("*").or(filters.join(","));
  if (subjectId) q = q.eq("subject_id", subjectId);
  const { data } = await q.order("created_at", { ascending: false }).limit(60);
  return gradeDue((data ?? []) as Rumour[]);
}

/** How many rumours have been spread about this fighter since a moment. Who and what stay hidden. */
export async function talkCount(userId: string, sinceIso: string) {
  const { data } = await createAdminClient().from("rumours").select("id").eq("subject_id", userId).gt("created_at", sinceIso);
  return (data ?? []).length;
}
