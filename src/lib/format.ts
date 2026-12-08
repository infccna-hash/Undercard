export function name(p: { handle: string; display_name?: string | null } | null | undefined) {
  if (!p) return "Unknown";
  return p.display_name?.trim() || p.handle;
}

/** "5 min ago" in English (kept for callers that have no viewer language). */
export function timeAgo(iso: string, now = Date.now()) {
  return ago("en", iso, now);
}

const JUST_NOW: Record<string, string> = { en: "just now", fr: "à l'instant", ar: "الآن" };

/**
 * How long ago, in the viewer's language: "5 min ago", "il y a 5 min",
 * "قبل 5 دقائق". English keeps its short house style; the others use the
 * platform's own wording, which knows their plurals.
 */
export function ago(locale: string, iso: string, now = Date.now()) {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (!Number.isFinite(s)) return "";
  if (s < 60) return JUST_NOW[locale] ?? JUST_NOW.en;
  const m = Math.round(s / 60);
  const h = Math.round(m / 60);
  const d = Math.round(h / 24);
  if (locale === "en") return m < 60 ? `${m} min ago` : h < 24 ? `${h} h ago` : `${d} d ago`;
  // Latin digits in Arabic too, as everywhere else in the club.
  const rtf = new Intl.RelativeTimeFormat(locale === "ar" ? "ar-u-nu-latn" : locale, { numeric: "always", style: "short" });
  return m < 60 ? rtf.format(-m, "minute") : h < 24 ? rtf.format(-h, "hour") : rtf.format(-d, "day");
}

export function slugify(input: string) {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function signed(n: number) {
  return n > 0 ? `+${n}` : `${n}`;
}
