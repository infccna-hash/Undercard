import { dismissWelcome } from "@/app/actions/daily";
import { FighterAvatar } from "@/components/game-ui";

/** First-visit pop-up. Shown until the player dismisses it, either way. */
export function WelcomeModal({ handle }: { handle: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-ink/70 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        className="card-game-lg w-full max-w-lg -rotate-1 overflow-hidden"
      >
        <div className="flex items-center justify-between border-b-[3px] border-ink bg-ink px-5 py-2.5 text-paper">
          <span className="game text-sm">Undercard</span>
          <span className="text-xs font-bold text-volt">Members only</span>
        </div>
        <div className="p-6 sm:p-7">
          <div className="flex items-center gap-4">
            <FighterAvatar handle={handle} size={64} />
            <h2 id="welcome-title" className="display-pop text-3xl sm:text-4xl">You found the basement</h2>
          </div>
          <p className="mt-5 text-lg font-medium leading-snug">
            Up there you&apos;re a job title and a bank balance. Down here you&apos;re a handle, a record, and the bruises you
            carry.
          </p>
          <ul className="mt-5 space-y-2.5">
            {[
              "What happens in a chapter stays in the chapter.",
              "You fight the person in front of you, not the leaderboard.",
              "Everyone leaves marked. Even the winner.",
              "Nobody buys respect. You earn it one night at a time.",
            ].map((rule) => (
              <li key={rule} className="flex items-start gap-3 font-bold">
                <span aria-hidden className="mt-1.5 inline-block size-3 shrink-0 rotate-45 rounded-[3px] border-[1.5px] border-ink bg-p2" />
                {rule}
              </li>
            ))}
          </ul>
          <p className="mt-5 text-sm font-medium text-muted">
            Your first fight is waiting: The Wall, a house fighter who covers up a lot. Watch for the hint on the fight screen.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <form action={dismissWelcome}>
              <input type="hidden" name="then" value="fight" />
              <button className="btn px-6 py-3.5 text-lg" autoFocus>Take your first fight</button>
            </form>
            <form action={dismissWelcome}>
              <input type="hidden" name="then" value="look" />
              <button className="btn-quiet px-5 py-3.5">Look around first</button>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
}
