"use server";

import { revalidatePath } from "next/cache";
import { currentFighter } from "@/lib/auth";
import { commentOn, createPost, deleteOwn, hideOnWall, reactOnWall, reportOnWall, restoreOnWall, type WallKind } from "@/lib/game/wall";
import type { ActionState } from "@/lib/types";

const kindOf = (v: unknown): WallKind | null => (v === "post" || v === "comment" ? v : null);

export async function postToWall(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await currentFighter();
  if (!me) return { error: "Sign in first." };
  const res = await createPost(me, String(form.get("body") ?? ""));
  if (!res.ok) return { error: res.error };
  revalidatePath("/");
  return { ok: "Posted." };
}

export async function commentOnPost(postId: string, body: string): Promise<{ ok: boolean; error?: string }> {
  const me = await currentFighter();
  if (!me) return { ok: false, error: "Sign in first." };
  const res = await commentOn(me, postId, body);
  if (!res.ok) return { ok: false, error: res.error };
  revalidatePath("/");
  return { ok: true };
}

export async function reactOnPost(kind: string, id: string, reaction: string): Promise<{ ok: boolean; error?: string }> {
  const me = await currentFighter();
  if (!me) return { ok: false, error: "Sign in first." };
  const k = kindOf(kind);
  if (!k) return { ok: false, error: "Unknown target." };
  const res = await reactOnWall(me, { kind: k, id }, reaction);
  if (!res.ok) return { ok: false, error: res.error };
  revalidatePath("/");
  return { ok: true };
}

/** Report, take back your own, or (moderators) hide and restore. */
export async function wallAction(what: string, kind: string, id: string): Promise<{ ok: boolean; error?: string; note?: string }> {
  const me = await currentFighter();
  if (!me) return { ok: false, error: "Sign in first." };
  const k = kindOf(kind);
  if (!k) return { ok: false, error: "Unknown target." };
  const res =
    what === "report" ? await reportOnWall(me, k, id)
    : what === "delete" ? await deleteOwn(me, k, id)
    : what === "hide" ? await hideOnWall(me, k, id)
    : what === "restore" ? await restoreOnWall(me, k, id)
    : { ok: false as const, error: "Unknown action." };
  revalidatePath("/");
  revalidatePath("/admin");
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, note: what === "report" ? "Reported. They won't know it was you." : "Done." };
}

/** Form wrapper for the /admin page's Restore button. */
export async function restoreWallForm(_: ActionState, form: FormData): Promise<ActionState> {
  const res = await wallAction("restore", String(form.get("kind") ?? ""), String(form.get("id") ?? ""));
  return res.ok ? { ok: "Restored." } : { error: res.error ?? "Couldn't restore it." };
}
