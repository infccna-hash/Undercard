import Link from "next/link";
import { chooseFirstNight, closeCeremony } from "@/app/actions/first-night";
import { dismissWelcome } from "@/app/actions/daily";
import { WelcomeModal } from "@/components/welcome-modal";
import { currentBeats, DONE, DOOR_ALONE, nextCeremony, showChecklist, type Beat, type Ceremony } from "@/lib/game/first-night";
import { loadDeeds } from "@/lib/game/first-night-load";
import type { Profile } from "@/lib/types";

/**
 * The First Night checklist: the Doorman walks a new fighter through their
 * first steps. Done steps stay ticked so a player who leaves can see where
 * they stopped; the next step carries the Doorman's line and a way in.
 */
export function FirstNightPanel({ stage, beats }: { stage: "first" | "later"; beats: Beat[] }) {
  const next = beats.find((b) => !b.done);
  // The first night counts picking a handle as its first step.
  const steps = stage === "first" ? beats.length + 1 : beats.length;
  const doneCount = beats.filter((b) => b.done).length + (stage === "first" ? 1 : 0);
  return (
    <section aria-labelledby="first-night" className="card-game overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-[3px] border-ink bg-ink px-4 py-2 text-paper">
        <h2 id="first-night" className="game text-base">{stage === "first" ? "Your first night" : "When you're ready"}</h2>
        <span className="text-xs font-bold text-volt">{doneCount} of {steps} done</span>
      </div>
      {next ? (
        <div className="bg-volt-soft px-4 py-4">
          <p className="game text-xl leading-tight">{next.title}</p>
          <p className="mt-1.5 font-medium">
            <span className="font-bold">The Doorman: </span>
            {next.line}
          </p>
          <NextAction beat={next} />
        </div>
      ) : null}
      <ol className="flex flex-wrap gap-x-4 gap-y-1 border-t-2 border-ink/10 px-4 py-2 text-sm">
        {stage === "first" ? <Step done title="Pick a handle" /> : null}
        {beats.map((b) => (
          <Step key={b.key} done={b.done} title={b.title} current={b === next} />
        ))}
      </ol>
      <form action={chooseFirstNight} className="border-t-2 border-ink/10 px-4 py-2 text-right">
        <input type="hidden" name="mark" value={DONE} />
        <button className="text-xs font-bold text-muted hover:text-p2">I know my way around. Put this away.</button>
      </form>
    </section>
  );
}

function NextAction({ beat }: { beat: Beat }) {
  if (beat.key === "fight") {
    return (
      <form action={dismissWelcome} className="mt-3">
        <input type="hidden" name="then" value="fight" />
        <button className="btn px-5 py-2.5">Fight The Wall</button>
      </form>
    );
  }
  if (beat.key === "door") {
    return (
      <div className="mt-2 flex flex-wrap gap-2">
        <Link href="/chapters" className="btn px-4 py-2 text-sm">Find a chapter</Link>
        <form action={chooseFirstNight}>
          <input type="hidden" name="mark" value={DOOR_ALONE} />
          <button className="btn-quiet px-4 py-2 text-sm">Keep going alone</button>
        </form>
      </div>
    );
  }
  const label = { win: "To the Basement", vow: "Write it", ghost: "Keep fighting", real: "Find a fighter" }[beat.key];
  return (
    <Link href={beat.href} className="btn mt-3 inline-block px-5 py-2.5">
      {label}
    </Link>
  );
}

function Step({ done, title, current = false }: { done: boolean; title: string; current?: boolean }) {
  return (
    <li className="flex items-center gap-1.5">
      <Tick done={done} />
      <span className={done ? "font-semibold text-muted line-through" : current ? "font-bold" : "font-semibold text-muted"}>{title}</span>
    </li>
  );
}

function Tick({ done }: { done: boolean }) {
  return (
    <span
      aria-label={done ? "Done" : "Not yet"}
      className={`mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-md border-2 border-ink text-xs font-black ${done ? "bg-win text-white" : "bg-card"}`}
    >
      {done ? "✓" : ""}
    </span>
  );
}

/** Rooms opening: one screen from the Doorman, then into the room or back where you were. */
export function CeremonyModal({ ceremony }: { ceremony: Ceremony }) {
  const many = ceremony.doors.length > 1;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-ink/70 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="ceremony-title" className="card-game-lg w-full max-w-md rotate-1 overflow-hidden">
        <div className="flex items-center justify-between border-b-[3px] border-ink bg-ink px-5 py-2.5 text-paper">
          <span className="game text-sm">{many ? "Doors open" : "A door opens"}</span>
          <span className="text-xs font-bold text-volt">The Doorman</span>
        </div>
        <div className="p-6">
          <h2 id="ceremony-title" className="display-pop text-4xl">{ceremony.title}</h2>
          <p className="mt-4 text-lg font-medium leading-snug">{ceremony.line}</p>
          {many ? (
            <ul className="mt-4 space-y-3">
              {ceremony.doors.map((d) => (
                <li key={d.href} className="rounded-xl border-2 border-ink bg-paper px-3 py-2">
                  <p className="game text-lg leading-tight">{d.title}</p>
                  <p className="text-sm font-medium">{d.line}</p>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-6 flex flex-wrap gap-3">
            {many ? (
              <form action={closeCeremony}>
                <input type="hidden" name="rooms" value={ceremony.rooms.join(",")} />
                <button className="btn px-5 py-3" autoFocus>Got it</button>
              </form>
            ) : (
              <>
                <form action={closeCeremony}>
                  <input type="hidden" name="rooms" value={ceremony.rooms.join(",")} />
                  <input type="hidden" name="then" value="go" />
                  <button className="btn px-5 py-3" autoFocus>Go in</button>
                </form>
                <form action={closeCeremony}>
                  <input type="hidden" name="rooms" value={ceremony.rooms.join(",")} />
                  <button className="btn-quiet px-5 py-3">Later</button>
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
  return (
    <>
      {!me.welcomed_at ? <WelcomeModal handle={me.handle} /> : ceremony ? <CeremonyModal ceremony={ceremony} /> : null}
      {checklist ? <FirstNightPanel stage={checklist.stage} beats={checklist.beats} /> : null}
    </>
  );
}
