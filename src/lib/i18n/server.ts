import "server-only";
import { cookies, headers } from "next/headers";
import { getViewer } from "@/lib/auth";
import { env } from "@/lib/env";
import { isKey, isLocale, translate, type Key, type Locale } from "./dict";
import { fromAcceptLanguage } from "./detect";

/**
 * The viewer's language. Signed in: the choice saved on their profile, so it
 * follows them to every device (Settings and the language switch both save it).
 * Otherwise: the cookie a language switch set, else what their phone or browser
 * asks for, else English. A new player's language is saved on the profile when
 * they pick a handle.
 */
export async function getLocale(): Promise<Locale> {
  if (env.isConfigured()) {
    try {
      const { profile } = await getViewer();
      if (profile && isLocale(profile.locale)) return profile.locale;
    } catch {}
  }
  const c = (await cookies()).get("uc_locale")?.value;
  if (isLocale(c)) return c;
  return fromAcceptLanguage((await headers()).get("accept-language")) ?? "en";
}

/** A translator for server components. */
export async function getT() {
  const locale = await getLocale();
  return Object.assign((key: Key, vars?: Record<string, string | number>) => translate(locale, key, vars), { locale });
}
export type Translator = Awaited<ReturnType<typeof getT>>;

/** A house fighter's tell: the one stored on their profile in English, a translation in French or Arabic when we have one. */
export function houseTell(t: Translator, handle: string, stored: string | null): string | null {
  const k = `tell.${handle}`;
  return t.locale !== "en" && isKey(k) ? t(k) : stored;
}
