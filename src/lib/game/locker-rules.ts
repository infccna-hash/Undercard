/**
 * Locker Room rules that don't need the database: what a message may not
 * carry. Contact details and links are blocked so deals and harassment can't
 * move off the club, where nobody can see or report them.
 */

export const MESSAGE_MAX = 300;
export const MESSAGE_DAYS = 14;
export const MUTE_HOURS = 24;
/** Reports from this many different members hide a message until a moderator looks. */
export const HIDE_AT_REPORTS = 3;

const PATTERNS: { why: string; re: RegExp }[] = [
  { why: "Links stay out of the locker room.", re: /\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]+\.(com|net|org|io|me|gg|app|co|xyz|ly|link)\b/i },
  { why: "No email addresses in here.", re: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i },
  { why: "No phone numbers in here.", re: /(?:\+?\d[\s\-().]*){8,}/ },
  { why: "Deals and payments stay off the chat.", re: /\b(paypal|venmo|cash\s?app|revolut|zelle|wise\.com|whatsapp|telegram|t\.me|wa\.me|snapchat|discord\.gg)\b/i },
];

/** Why a message can't be sent, or null if it can. */
export function messageProblem(raw: string): string | null {
  const body = raw.trim();
  if (!body) return "Say something first.";
  if (body.length > MESSAGE_MAX) return `Keep it under ${MESSAGE_MAX} characters.`;
  for (const p of PATTERNS) if (p.re.test(body)) return p.why;
  return null;
}
