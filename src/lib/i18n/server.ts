import "server-only";
import { cookies } from "next/headers";
import { getViewer } from "@/lib/auth";
import { env } from "@/lib/env";
import { isLocale, translate, type Key, type Locale } from "./dict";

/** The viewer's language: the cookie set in Settings, else their saved choice, else English. */
export async function getLocale(): Promise<Locale> {
  const c = (await cookies()).get("uc_locale")?.value;
  if (isLocale(c)) return c;
  if (!env.isConfigured()) return "en";
  try {
    const { profile } = await getViewer();
    if (profile && isLocale(profile.locale)) return profile.locale;
  } catch {}
  return "en";
}

/** A translator for server components. */
export async function getT() {
  const locale = await getLocale();
  return Object.assign((key: Key, vars?: Record<string, string | number>) => translate(locale, key, vars), { locale });
}
