import Link from "next/link";
import { chooseFirstNight, closeCeremony } from "@/app/actions/first-night";
import { dismissWelcome } from "@/app/actions/daily";
import { DONE, DOOR_ALONE, type Beat } from "@/lib/game/first-night";

/**
 * The First Night checklist: the Doorman walks a new fighter through their
 * first steps. Done steps stay ticked so a player who leaves can see where
 * they stopped; the next step carries the Doorman's line and a way in.
 */
export function FirstNightPanel({ beats }: { beats: Beat[] }) {
  const next = beats.find((b) => !b.done);
  const doneCount = beats.filter((b) => b.done).length;
  return (
    <section aria-labelledby="first-night" className="card-game overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-[3px] border-ink bg-ink px-4 py-2 text-paper">
        <h2 id="first-night" className="game text-base">Your first night</h2>
        <span className="text-xs font-bold text-volt">{doneCount + 1} of {beats.length + 1}</span>
      </div>
      <ol className="divide-y-2 divide-ink/10">
        <Step done title="Pick a handle" />
        {beats.map((b) => (
          <li key={b.key} className={`px-4 py-3 ${b === next ? "bg-volt-soft" : ""}`}>
            <div className="flex items-start gap-3">
              <Tick done={b.done} />
              <div className="min-w-0 flex-1">
                <p className={`font-bold ${b.done ? "text-muted line-through" : ""}`}>{b.title}</p>
                {b === next ? (
                  <>
                    <p className="mt-1 text-sm font-medium">
                      <span className="font-bold">The Doorman: </span>
                      {b.line}
                    </p>
                    <NextAction beat={b} />
                  </>
                ) : null}
              </div>
            </div>
          </li>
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
      <form action={dismissWelcome} className="mt-2">
        <input type="hidden" name="then" value="fight" />
        <button className="btn px-4 py-2 text-sm">Fight The Wall</button>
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
    <Link href={beat.href} className="btn mt-2 inline-block px-4 py-2 text-sm">
      {label}
    </Link>
  );
}

function Step({ done, title }: { done: boolean; title: string }) {
  return (
    <li className="px-4 py-3">
      <div className="flex items-start gap-3">
        <Tick done={done} />
        <p className="font-bold text-muted line-through">{title}</p>
      </div>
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

/** A room opening: one screen from the Doorman, then into the room or back to the dashboard. */
export function CeremonyModal({ ceremony }: { ceremony: { title: string; line: string; rooms: string[] } }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-ink/70 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="ceremony-title" className="card-game-lg w-full max-w-md rotate-1 overflow-hidden">
        <div className="flex items-center justify-between border-b-[3px] border-ink bg-ink px-5 py-2.5 text-paper">
          <span className="game text-sm">A door opens</span>
          <span className="text-xs font-bold text-volt">The Doorman</span>
        </div>
        <div className="p-6">
          <h2 id="ceremony-title" className="display-pop text-4xl">{ceremony.title}</h2>
          <p className="mt-4 text-lg font-medium leading-snug">{ceremony.line}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <form action={closeCeremony}>
              <input type="hidden" name="rooms" value={ceremony.rooms.join(",")} />
              <input type="hidden" name="then" value="go" />
              <button className="btn px-5 py-3" autoFocus>Go in</button>
            </form>
            <form action={closeCeremony}>
              <input type="hidden" name="rooms" value={ceremony.rooms.join(",")} />
              <button className="btn-quiet px-5 py-3">Later</button>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
}
