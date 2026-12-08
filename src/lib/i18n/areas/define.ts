/**
 * One area of the game's words. French and Arabic must cover every English
 * key, so a missing translation fails the type check instead of showing up as
 * English on someone's screen.
 */
export function area<const E extends Record<string, string>>(en: E, fr: Record<keyof E, string>, ar: Record<keyof E, string>) {
  return { en, fr, ar };
}
