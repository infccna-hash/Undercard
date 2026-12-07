import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";

export type ModAction = "report_reviewed" | "report_dismissed" | "message_hidden" | "message_restored" | "muted" | "unmuted" | "post_hidden" | "post_restored";

export interface ReportRow {
  id: string;
  reporter_id: string;
  subject_id: string;
  kind: string;
  detail: string | null;
  status: "open" | "reviewed" | "dismissed";
  created_at: string;
}

export const isModerator = (p: Pick<Profile, "moderator"> | null | undefined) => !!p?.moderator;

/** Every moderator action goes in the log, with who did it. */
export async function logAction(mod: Profile, action: ModAction, targetKind: "report" | "message" | "profile" | "post" | "comment", targetId: string, note?: string | null) {
  await createAdminClient().from("mod_actions").insert({ moderator_id: mod.id, action, target_kind: targetKind, target_id: targetId, note: note?.trim().slice(0, 500) || null });
}

/** Reports to read, oldest open first. The reporter is never shown, even to moderators. */
export async function reportsFor(mod: Profile, status: ReportRow["status"] = "open", limit = 50) {
  if (!isModerator(mod)) return [];
  const { data } = await createAdminClient()
    .from("reports")
    .select("id, subject_id, kind, detail, status, created_at")
    .eq("status", status)
    .order("created_at", { ascending: status === "open" })
    .limit(limit);
  return (data ?? []) as Omit<ReportRow, "reporter_id">[];
}

/** How many open reports each subject has: a pattern matters more than one report. */
export async function openCountsBySubject(mod: Profile, subjectIds: string[]) {
  const out = new Map<string, number>();
  if (!isModerator(mod) || !subjectIds.length) return out;
  const { data } = await createAdminClient().from("reports").select("subject_id").eq("status", "open").in("subject_id", subjectIds);
  for (const r of data ?? []) out.set(r.subject_id as string, (out.get(r.subject_id as string) ?? 0) + 1);
  return out;
}

export async function closeReport(mod: Profile, reportId: string, outcome: "reviewed" | "dismissed", note?: string | null) {
  if (!isModerator(mod)) return { ok: false as const, error: "Moderators only." };
  const { data, error } = await createAdminClient().from("reports").update({ status: outcome }).eq("id", reportId).eq("status", "open").select("id");
  if (error) return { ok: false as const, error: "Couldn't update the report." };
  if (!data?.length) return { ok: false as const, error: "That report was already closed." };
  await logAction(mod, outcome === "reviewed" ? "report_reviewed" : "report_dismissed", "report", reportId, note);
  return { ok: true as const };
}

export async function recentActions(mod: Profile, limit = 20) {
  if (!isModerator(mod)) return [];
  const { data } = await createAdminClient().from("mod_actions").select("*").order("created_at", { ascending: false }).limit(limit);
  return (data ?? []) as { id: number; moderator_id: string; action: ModAction; target_kind: string; target_id: string; note: string | null; created_at: string }[];
}
