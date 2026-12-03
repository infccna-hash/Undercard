import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { NewNotification } from "./notify";

/**
 * Email as a second channel, through Resend's HTTP API (no SDK).
 * Switched on by RESEND_API_KEY and EMAIL_FROM ("Undercard <fights@yourdomain>").
 * Only for fighters who opted in, only for the notifications that need an
 * answer, and at most one email per fight (or link) per hour.
 */

export const EMAIL_KINDS = new Set(["turn_resolved", "challenge_sent", "challenge_accepted", "fight_finished", "chapter_request", "grudge_offered"]);

export const emailConfigured = () => !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM;

export async function maybeEmail(n: NewNotification): Promise<boolean> {
  if (!emailConfigured() || !EMAIL_KINDS.has(n.kind)) return false;
  const db = createAdminClient();
  const { data: p } = await db.from("profiles").select("email_opt_in").eq("id", n.userId).maybeSingle<{ email_opt_in: boolean }>();
  if (!p?.email_opt_in) return false;
  const { data: ok } = await db.rpc("hit_limit", { p_key: `email:${n.userId}:${n.link ?? n.kind}`, p_window_seconds: 3600, p_max: 1 });
  if ((Array.isArray(ok) ? (ok[0] as { hit_limit?: boolean })?.hit_limit : ok) === false) return false;
  const { data: u } = await db.auth.admin.getUserById(n.userId);
  const to = u?.user?.email;
  if (!to) return false;
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const link = n.link ? `${site}${n.link}` : site || null;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to,
      subject: n.title,
      text: [n.body ?? "", link ? `\n${link}` : "", "\n\nTurn these emails off in Settings."].join(""),
      html: emailHtml(n.title, n.body ?? "", link),
    }),
  });
  return res.ok;
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function emailHtml(title: string, body: string, link: string | null) {
  return `<!doctype html><html><body style="margin:0;background:#eef3fb;font-family:Arial,sans-serif;color:#000">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:480px;background:#fff;border:3px solid #000;border-radius:14px">
<tr><td style="padding:14px 18px;border-bottom:3px solid #000;font-weight:900;font-size:18px">UNDERCARD</td></tr>
<tr><td style="padding:18px"><p style="margin:0 0 8px;font-size:18px;font-weight:700">${esc(title)}</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">${esc(body)}</p>
${link ? `<a href="${esc(link)}" style="display:inline-block;background:#ff3341;color:#fff;font-weight:700;text-decoration:none;padding:10px 18px;border:3px solid #000;border-radius:10px">Open the fight</a>` : ""}
</td></tr><tr><td style="padding:12px 18px;border-top:2px dashed #ccc;font-size:12px;color:#555">You get these because you turned on email in Settings.</td></tr>
</table></td></tr></table></body></html>`;
}
