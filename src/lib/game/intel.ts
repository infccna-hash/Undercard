import "server-only";
import { drainEvents, emit } from "./outbox";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Fight, FightRound, Profile } from "@/lib/types";
import { buildGhostModel, ghostTells, type GhostModel } from "./bots";
import { samplesFromRounds } from "./opponents";

/**
 * Intel: what you saw an opponent do. Built only from rounds the viewer took
 * part in (or that the viewer's ghost fought), from the last 14 days. A
 * shared file is a server-made snapshot, so it carries a "verified" stamp
 * nobody can forge.
 */

export const INTEL_FRESH_DAYS = 14;
export const INTEL_MIN_SAMPLES = 3;

export type IntelQuality = "rough" | "solid" | "sharp";
export const qualityOf = (samples: number): IntelQuality => (samples >= 20 ? "sharp" : samples >= 8 ? "solid" : "rough");

export interface IntelFile {
  targetId: string;
  model: GhostModel;
  samples: number;
  fights: number;
  observedUntil: string;
  quality: IntelQuality;
  tells: string[];
}

type Result = { ok: true } | { ok: false; error: string };

const since = () => new Date(Date.now() - INTEL_FRESH_DAYS * 24 * 3_600_000).toISOString();

/** Every fresh file the viewer holds, one per opponent they've faced. */
export async function myFiles(viewerId: string, onlyTarget?: string): Promise<IntelFile[]> {
  const db = createAdminClient();
  const { data: fightsData } = await db
    .from("fights")
    .select("id, challenger_id, opponent_id, mode, last_action_at")
    .or(`challenger_id.eq.${viewerId},opponent_id.eq.${viewerId}`)
    .gt("last_action_at", since())
    .limit(300);
  const fights = ((fightsData ?? []) as Pick<Fight, "id" | "challenger_id" | "opponent_id" | "mode" | "last_action_at">[]).filter((f) => {
    // A ghost isn't the person: skip fights where the target was a ghost.
    if (f.mode === "ghost" && f.challenger_id === viewerId) return false;
    if (f.mode === "house") return false;
    return true;
  });
  const byTarget = new Map<string, typeof fights>();
  for (const f of fights) {
    const target = f.challenger_id === viewerId ? f.opponent_id : f.challenger_id;
    if (onlyTarget && target !== onlyTarget) continue;
    byTarget.set(target, [...(byTarget.get(target) ?? []), f]);
  }
  if (!byTarget.size) return [];

  const { data: roundsData } = await db
    .from("fight_rounds")
    .select("fight_id, round, move_a, move_b")
    .in("fight_id", [...byTarget.values()].flat().map((f) => f.id));
  const rounds = (roundsData ?? []) as Pick<FightRound, "fight_id" | "round" | "move_a" | "move_b">[];

  const files: IntelFile[] = [];
  for (const [targetId, fs] of byTarget) {
    const samples = samplesFromRounds(targetId, fs, rounds);
    if (samples.length < INTEL_MIN_SAMPLES) continue;
    const model = buildGhostModel(samples);
    files.push({
      targetId,
      model,
      samples: samples.length,
      fights: new Set(fs.map((f) => f.id)).size,
      observedUntil: fs.map((f) => f.last_action_at).sort().at(-1)!,
      quality: qualityOf(samples.length),
      tells: ghostTells(model),
    });
  }
  return files.sort((x, y) => y.samples - x.samples);
}

export interface ReceivedFile extends IntelFile {
  id: string;
  fromId: string;
  sharedAt: string;
  fresh: boolean;
}

/** Files other fighters passed to the viewer, newest first. */
export async function receivedFiles(viewerId: string, onlyTarget?: string): Promise<ReceivedFile[]> {
  let q = createAdminClient().from("intel_shares").select("*").eq("to_id", viewerId);
  if (onlyTarget) q = q.eq("target_id", onlyTarget);
  const { data } = await q.order("created_at", { ascending: false }).limit(100);
  const cutoff = Date.now() - INTEL_FRESH_DAYS * 24 * 3_600_000;
  return ((data ?? []) as {
    id: string; from_id: string; target_id: string; model: GhostModel; samples: number; fights: number;
    observed_until: string; created_at: string;
  }[]).map((r) => ({
    id: r.id,
    fromId: r.from_id,
    targetId: r.target_id,
    model: r.model,
    samples: r.samples,
    fights: r.fights,
    observedUntil: r.observed_until,
    sharedAt: r.created_at,
    quality: qualityOf(r.samples),
    tells: ghostTells(r.model),
    fresh: new Date(r.observed_until).getTime() > cutoff,
  }));
}

/** Pass your file on a fighter to someone else. The snapshot is built here, never taken from the client. */
export async function shareIntel(from: Pick<Profile, "id">, toId: string, targetId: string): Promise<Result> {
  if (toId === targetId) return { ok: false, error: "You can't hand someone their own file." };
  if (from.id === toId) return { ok: false, error: "That's you." };
  const [file] = await myFiles(from.id, targetId);
  if (!file) return { ok: false, error: "You don't have a fresh file on that fighter. Fight them first." };
  const { error } = await createAdminClient().from("intel_shares").insert({
    from_id: from.id,
    to_id: toId,
    target_id: targetId,
    model: file.model,
    samples: file.samples,
    fights: file.fights,
    observed_until: file.observedUntil,
  });
  if (error) return { ok: false, error: "Couldn't pass the file on. Try again." };
  // The subject hears that their file is going around (at most once a day), never who passed it.
  const { data: subject } = await createAdminClient().from("profiles").select("is_house").eq("id", targetId).maybeSingle();
  if (subject && !subject.is_house) {
    await emit("intel_circulating", null, { subject: targetId, share_id: `${targetId}:${new Date().toISOString().slice(0, 10)}` });
    await drainEvents();
  }
  return { ok: true };
}

/** How many times this fighter's file has changed hands since a moment. Who passed it stays secret. */
export async function circulatingCount(userId: string, sinceIso: string) {
  const { data } = await createAdminClient()
    .from("intel_shares")
    .select("id")
    .eq("target_id", userId)
    .gt("created_at", sinceIso);
  return (data ?? []).length;
}
