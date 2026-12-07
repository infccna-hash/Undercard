import { dismissWelcome } from "@/app/actions/daily";
import { FighterAvatar } from "@/components/game-ui";
import { LanguageSwitch } from "@/components/language-switch";
import { getT } from "@/lib/i18n/server";
import type { Key } from "@/lib/i18n/dict";

/** The menu entries a new player needs first, each with one line on what's behind it. */
const MAP: { nav: Key; line: Key }[] = [
  { nav: "nav.stairwell", line: "intro.map.stairwell" },
  { nav: "nav.fights", line: "intro.map.fights" },
  { nav: "nav.gym", line: "intro.map.gym" },
  { nav: "nav.fighters", line: "intro.map.fighters" },
];

/**
 * First-visit pop-up: what this game is, where things are, and one button
 * into the first fight. In the player's language, with a switch at the top for
 * anyone who landed in the wrong one. Shown until they dismiss it, either way.
 */
export async function WelcomeModal({ handle }: { handle: string }) {
  const t = await getT();
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/70 p-4 sm:items-center">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        className="card-game-lg w-full max-w-lg overflow-hidden"
      >
        <div className="flex items-center justify-between border-b-[3px] border-ink bg-ink px-5 py-2.5 text-paper">
          <span className="game text-sm">Undercard</span>
          <span className="text-xs font-bold text-volt">{t("intro.badge")}</span>
        </div>
        <div className="p-6 sm:p-7">
          <LanguageSwitch current={t.locale} label={t("lang.label")} className="mb-5" />
          <div className="flex items-center gap-4">
            <FighterAvatar handle={handle} size={56} />
            <h2 id="welcome-title" className="display-pop min-w-0 break-words text-3xl sm:text-4xl">
              {t("intro.title", { handle })}
            </h2>
          </div>
          <p className="mt-5 text-xl font-bold leading-snug">{t("intro.what")}</p>
          <p className="mt-2 text-lg font-medium leading-snug">{t("intro.how")}</p>
          <h3 className="game mt-5 text-base">{t("intro.mapTitle")}</h3>
          <ul className="mt-2 space-y-1.5">
            {MAP.map((m) => (
              <li key={m.nav} className="flex items-start gap-3">
                <span aria-hidden className="mt-1.5 inline-block size-3 shrink-0 rotate-45 rounded-[3px] border-[1.5px] border-ink bg-p2" />
                <span className="font-medium">
                  <span className="font-black">{t(m.nav)}</span> · {t(m.line)}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-5 rounded-xl border-2 border-ink bg-volt-soft px-3 py-2 text-sm font-semibold">{t("intro.first")}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <form action={dismissWelcome}>
              <input type="hidden" name="then" value="fight" />
              <button className="btn px-6 py-3.5 text-lg" autoFocus>{t("intro.go")}</button>
            </form>
            <form action={dismissWelcome}>
              <input type="hidden" name="then" value="look" />
              <button className="btn-quiet px-5 py-3.5">{t("intro.look")}</button>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
}
