import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { pushConfigured, sendPush } from "./push";
import { emailConfigured, maybeEmail } from "./email";

export interface NewNotification {
  userId: string;
  kind: string;
  title: string;
  body?: string | null;
  link?: string | null;
  /** Same key, same notification: retries never notify twice. */
  dedupe: string;
}

/** Put a line in someone's inbox (and on their phone, if they turned push on). Returns false if it was already sent. */
export async function notify(n: NewNotification) {
  const db = createAdminClient();
  const { data, error } = await db
    .from("notifications")
    .insert({ user_id: n.userId, kind: n.kind, title: n.title, body: n.body ?? null, link: n.link ?? null, dedupe: n.dedupe })
    .select("id");
  if (error || !data?.length) return false;
  if (pushConfigured()) {
    try {
      const sent = await sendPush(n.userId, { title: n.title, body: n.body, link: n.link, tag: n.kind });
      if (sent) await db.from("notifications").update({ pushed_at: new Date().toISOString() }).eq("id", (data[0] as { id: number }).id);
    } catch (e) {
      console.error("push failed", e);
    }
  }
  if (emailConfigured()) {
    try {
      await maybeEmail(n);
    } catch (e) {
      console.error("email failed", e);
    }
  }
  return true;
}
