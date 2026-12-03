"use client";

import { createContext, useContext } from "react";
import { translate, type Key, type Locale } from "./dict";

const LocaleContext = createContext<Locale>("en");

export function I18nProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

/** A translator for client components. */
export function useT() {
  const locale = useContext(LocaleContext);
  return Object.assign((key: Key, vars?: Record<string, string | number>) => translate(locale, key, vars), { locale });
}
