import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Web push, if the deployment has VAPID keys. Generate a pair once with
 * `npx web-push generate-vapid-keys` and set VAPID_PUBLIC_KEY,
 * VAPID_PRIVATE_KEY and NEXT_PUBLIC_VAPID_PUBLIC_KEY (same public key).
 * Without them the inbox still works; nothing is pushed.
 */
export function pushConfigured() {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

export async function sendPush(userId: string, payload: { title: string; body?: string | null; link?: string | null; tag?: string }) {
  if (!pushConfigured()) return 0;
  const webpush = (await import("web-push")).default;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT ?? "mailto:fights@undercard.invalid",
    process.env.VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );
  const db = createAdminClient();
  const { data: subs } = await db.from("push_subscriptions").select("*").eq("user_id", userId);
  let sent = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint as string, keys: { p256dh: s.p256dh as string, auth: s.auth as string } },
        JSON.stringify(payload),
        { TTL: 6 * 3600 },
      );
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      // The browser dropped this subscription; forget it.
      if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint as string);
    }
  }
  return sent;
}
