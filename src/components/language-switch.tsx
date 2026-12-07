import { setLocale } from "@/app/actions/profile";
import { LOCALES, type Locale } from "@/lib/i18n/dict";

/** Each language in its own words, so anyone can find theirs whatever the page is in now. */
const NAMES: Record<Locale, string> = { en: "English", fr: "Français", ar: "العربية" };

/** Three small buttons: English · Français · العربية. The current one is filled in. */
export function LanguageSwitch({ current, label, className = "" }: { current: Locale; label: string; className?: string }) {
  return (
    <form action={setLocale} className={`flex flex-wrap items-center gap-1.5 ${className}`} aria-label={label}>
      <span className="sr-only">{label}</span>
      {LOCALES.map((l) => (
        <button
          key={l}
          name="locale"
          value={l}
          lang={l}
          dir={l === "ar" ? "rtl" : "ltr"}
          aria-pressed={l === current}
          className={`rounded-full border-2 border-ink px-3 py-1 text-sm font-bold ${l === current ? "bg-ink text-paper" : "bg-card hover:bg-volt-soft"}`}
        >
          {NAMES[l]}
        </button>
      ))}
    </form>
  );
}
