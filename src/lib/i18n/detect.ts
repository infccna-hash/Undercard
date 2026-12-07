import { isLocale, type Locale } from "./dict";

/**
 * The language a browser asks for, from its Accept-Language header, if it is
 * one we speak. "fr-FR,fr;q=0.9,en;q=0.8" gives "fr"; "de,en;q=0.5" gives "en";
 * "de" gives null. Entries are taken in order of their q weight, ties in order.
 */
export function fromAcceptLanguage(header: string | null | undefined): Locale | null {
  if (!header) return null;
  const wanted = header
    .split(",")
    .map((part, i) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const weight = q ? Number(q.slice(2)) : 1;
      return { lang: tag.trim().toLowerCase().split("-")[0], weight: Number.isFinite(weight) ? weight : 0, i };
    })
    .filter((w) => w.lang && w.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.i - b.i);
  for (const w of wanted) if (isLocale(w.lang)) return w.lang;
  return null;
}
