import Link from "next/link";
import { chooseFirstNight, closeCeremony } from "@/app/actions/first-night";
import { dismissWelcome } from "@/app/actions/daily";
import { WelcomeModal } from "@/components/welcome-modal";
import { currentBeats, DONE, DOOR_ALONE, nextCeremony, showChecklist, type Beat, type Ceremony } from "@/lib/game/first-night";
import { loadDeeds } from "@/lib/game/first-night-load";
import type { Profile } from "@/lib/types";
import { LanguageSwitch } from "@/components/language-switch";
import { getT } from "@/lib/i18n/server";
import { isKey } from "@/lib/i18n/dict";

type T = Awaited<ReturnType<typeof getT>>;

/** A door's words in the viewer's language, falling back to the English in the room list. */
function doorWords(t: T, group: string, title: string, line: string) {
  const tk = `cer.${group}.title`;
  const lk = `cer.${group}.line`;
  return isKey(tk) && isKey(lk) ? { title: t(tk), line: t(lk) } : { title, line };
}

/**
 * The First Night checklist: the Doorman walks a new fighter through their
 * first steps. Done steps stay ticked so a player who leaves can see where
 * they stopped; the next step carries the Doorman's line and a way in.
 */
export function FirstNightPanel({ stage, beats, t }: { stage: "first" | "later"; beats: Beat[]; t: T }) {
  const next = beats.find((b) => !b.done);
  // The first night counts picking a handle as its first step.
  const steps = stage === "first" ? beats.length + 1 : beats.length;
  const doneCount = beats.filter((b) => b.done).length + (stage === "first" ? 1 : 0);
  return (
    <section aria-labelledby="first-night" className="card-game overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-[3px] border-ink bg-ink px-4 py-2 text-paper">
        <h2 id="first-night" className="game text-base">{stage === "first" ? t("fn.first") : t("fn.later")}</h2>
        <span className="text-xs font-bold text-volt">{t("fn.count", { done: doneCount, n: steps })}</span>
      </div>
      {next ? (
        <div className="bg-volt-soft px-4 py-4">
          <p className="game text-xl leading-tight">{t(`fn.${next.key}.title`)}</p>
          <p className="mt-1.5 font-medium">
            <span className="font-bold">{t("fn.doorman")} </span>
            {t(`fn.${next.key}.line`)}
          </p>
          <NextAction beat={next} t={t} />
        </div>
      ) : null}
      <ol className="flex flex-wrap gap-x-4 gap-y-1 border-t-2 border-ink/10 px-4 py-2 text-sm">
        {stage === "first" ? <Step done title={t("onb.title")} t={t} /> : null}
        {beats.map((b) => (
          <Step key={b.key} done={b.done} title={t(`fn.${b.key}.title`)} current={b === next} t={t} />
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-ink/10 px-4 py-2">
        <LanguageSwitch current={t.locale} label={t("lang.label")} />
        <form action={chooseFirstNight}>
          <input type="hidden" name="mark" value={DONE} />
          <button className="text-xs font-bold text-muted hover:text-p2">{t("fn.hide")}</button>
        </form>
      </div>
    </section>
  );
}

function NextAction({ beat, t }: { beat: Beat; t: T }) {
  if (beat.key === "fight") {
    return (
      <form action={dismissWelcome} className="mt-3">
        <input type="hidden" name="then" value="fight" />
        <button className="btn px-5 py-2.5">{t("fn.fight.btn")}</button>
      </form>
    );
  }
  if (beat.key === "door") {
    return (
      <div className="mt-2 flex flex-wrap gap-2">
        <Link href="/chapters" className="btn px-4 py-2 text-sm">{t("fn.door.chapter")}</Link>
        <form action={chooseFirstNight}>
          <input type="hidden" name="mark" value={DOOR_ALONE} />
          <button className="btn-quiet px-4 py-2 text-sm">{t("fn.door.alone")}</button>
        </form>
      </div>
    );
  }
  const label = t(`fn.${beat.key}.btn`);
  return (
    <Link href={beat.href} className="btn mt-3 inline-block px-5 py-2.5">
      {label}
    </Link>
  );
}

function Step({ done, title, current = false, t }: { done: boolean; title: string; current?: boolean; t: T }) {
  return (
    <li className="flex items-center gap-1.5">
      <Tick done={done} t={t} />
      <span className={done ? "font-semibold text-muted line-through" : current ? "font-bold" : "font-semibold text-muted"}>{title}</span>
    </li>
  );
}

function Tick({ done, t }: { done: boolean; t: T }) {
  return (
    <span
      aria-label={done ? t("fn.done") : t("fn.notYet")}
      className={`mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-md border-2 border-ink text-xs font-black ${done ? "bg-win text-white" : "bg-card"}`}
    >
      {done ? "✓" : ""}
    </span>
  );
}

/** Rooms opening: one screen from the Doorman, then into the room or back where you were. */
export function CeremonyModal({ ceremony, t }: { ceremony: Ceremony; t: T }) {
  const many = ceremony.doors.length > 1;
  const head = many
    ? { title: t("cer.manyTitle", { n: ceremony.doors.length }), line: t("cer.manyLine") }
    : doorWords(t, ceremony.group, ceremony.title, ceremony.line);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-ink/70 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="ceremony-title" className="card-game-lg w-full max-w-md rotate-1 overflow-hidden">
        <div className="flex items-center justify-between border-b-[3px] border-ink bg-ink px-5 py-2.5 text-paper">
          <span className="game text-sm">{many ? t("cer.many") : t("cer.one")}</span>
          <span className="text-xs font-bold text-volt">{t("cer.doorman")}</span>
        </div>
        <div className="p-6">
          <h2 id="ceremony-title" className="display-pop text-4xl">{head.title}</h2>
          <p className="mt-4 text-lg font-medium leading-snug">{head.line}</p>
          {many ? (
            <ul className="mt-4 space-y-3">
              {ceremony.doors.map((d) => {
                const w = doorWords(t, d.group, d.title, d.line);
                return (
                  <li key={d.href} className="rounded-xl border-2 border-ink bg-paper px-3 py-2">
                    <p className="game text-lg leading-tight">{w.title}</p>
                    <p className="text-sm font-medium">{w.line}</p>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <div className="mt-6 flex flex-wrap gap-3">
            {many ? (
              <form action={closeCeremony}>
                <input type="hidden" name="rooms" value={ceremony.rooms.join(",")} />
                <button className="btn px-5 py-3" autoFocus>{t("cer.gotIt")}</button>
              </form>
            ) : (
              <>
                <form action={closeCeremony}>
                  <input type="hidden" name="rooms" value={ceremony.rooms.join(",")} />
                  <input type="hidden" name="then" value="go" />
                  <button className="btn px-5 py-3" autoFocus>{t("cer.goIn")}</button>
                </form>
                <form action={closeCeremony}>
                  <input type="hidden" name="rooms" value={ceremony.rooms.join(",")} />
                  <button className="btn-quiet px-5 py-3">{t("cer.later")}</button>
                </form>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * Everything the First Night puts on a page, in one place: the welcome on the
 * first visit, then any doors that opened, then the checklist. The wall (home)
 * and the dashboard both use it, so a new fighter sees the same thing on either.
 */
export async function FirstNightTop({ me }: { me: Profile }) {
  const { deeds, marks } = await loadDeeds(me);
  const ceremony = me.welcomed_at ? nextCeremony(deeds, marks) : null;
  const checklist = showChecklist(deeds, marks) ? currentBeats(deeds, marks) : null;
  const t = await getT();
  return (
    <>
      {!me.welcomed_at ? <WelcomeModal handle={me.handle} /> : ceremony ? <CeremonyModal ceremony={ceremony} t={t} /> : null}
      {checklist ? <FirstNightPanel stage={checklist.stage} beats={checklist.beats} t={t} /> : null}
    </>
  );
}
