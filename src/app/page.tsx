import Link from "next/link";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { FighterAvatar, MoveToken } from "@/components/game-ui";
import { HealthBar } from "@/components/health-bar";
import { MoveCard } from "@/components/move-card";
import { MOVES } from "@/lib/game/engine";

export default async function Home() {
  const { user } = await getViewer();
  if (user) redirect("/dashboard");

  return (
    <div className="space-y-16">
      <section className="grid items-center gap-10 pt-4 lg:grid-cols-[1.1fr_1fr]">
        <div className="min-w-0">
          <p className="chip mb-5 bg-volt px-3 py-1 text-sm">Invite-only fight club</p>
          <h1 className="display-pop text-[clamp(2.6rem,11.5vw,5.25rem)] lg:text-[clamp(3rem,6vw,5.25rem)]">Undercard</h1>
          <p className="mt-6 max-w-md text-xl font-medium leading-snug">
            Fight your friends one combo at a time. Throw three moves, wait for theirs, and watch who read who.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/login?mode=signup" className="btn px-6 py-3.5 text-lg">Start fighting</Link>
            <Link href="/login" className="btn-quiet px-6 py-3.5 text-lg">Sign in</Link>
          </div>
        </div>

        {/* A fight in progress, as it looks in the game */}
        <div className="card-game-lg overflow-hidden" aria-label="Example fight">
          <div className="flex items-center justify-between border-b-[3px] border-ink bg-ink px-4 py-2 text-paper">
            <span className="game text-sm">Round 6</span>
            <span className="text-xs font-bold text-volt">Live</span>
          </div>
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3 p-5">
            <div className="min-w-0">
              <FighterAvatar handle="nightshift" side="p1" size={72} />
              <p className="game mt-2 truncate text-lg">Nightshift</p>
              <div className="mt-2"><HealthBar hp={58} maxHp={92} side="p1" label="Nightshift health" /></div>
            </div>
            <span className="game pb-10 text-3xl text-p2">VS</span>
            <div className="flex min-w-0 flex-col items-end text-right">
              <FighterAvatar handle="brick_jaw" side="p2" size={72} />
              <p className="game mt-2 truncate text-lg">Brick Jaw</p>
              <div className="mt-2 w-full"><HealthBar hp={31} maxHp={100} side="p2" label="Brick Jaw health" /></div>
            </div>
          </div>
          <div className="flex items-center justify-center gap-3 border-t-[3px] border-ink bg-volt-soft px-4 py-3">
            <MoveToken move="feint" size={40} />
            <span
              className="slam game flex h-11 items-center px-4 text-lg"
              style={{
                background: "#ffd21f",
                clipPath: "polygon(8% 12%,30% 18%,40% 0,56% 16%,78% 4%,82% 26%,100% 30%,90% 50%,100% 72%,80% 76%,74% 100%,54% 84%,36% 98%,28% 78%,4% 86%,12% 62%,0 42%,14% 32%)",
              }}
            >
              Hit!
            </span>
            <MoveToken move="heavy" size={40} />
          </div>
          <p className="px-5 py-3 text-sm font-medium">Nightshift showed a look, slipped the haymaker, and punished it.</p>
        </div>
      </section>

      <section aria-labelledby="hand">
        <h2 id="hand" className="panel">Your hand</h2>
        <p className="mb-8 max-w-xl text-lg font-medium">
          Five moves. Each beats two and loses to two. Every turn you chain three into a combo: land hits in a row for bonus
          damage, block or feint to set up a counter, and find the secret combos nobody will tell you about.
        </p>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5 sm:gap-3">
          {MOVES.map((m, i) => (
            <div
              key={m}
              className="sm:[transform:rotate(var(--r))_translateY(var(--y))]"
              style={{ "--r": `${[-6, -3, 0, 3, 6][i]}deg`, "--y": `${[12, 3, 0, 3, 12][i]}px` } as React.CSSProperties}
            >
              <MoveCard move={m} />
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="how" className="grid gap-5 md:grid-cols-3">
        <h2 id="how" className="sr-only">How a fight works</h2>
        <Step n={1} title="Call someone out" color="#1a8cff">
          Challenge a fighter by handle. Fights are turn-based and asynchronous, so they can answer tonight or tomorrow.
        </Step>
        <Step n={2} title="Throw a combo" color="#ffd21f">
          Three moves a turn. Neither side sees the other&apos;s combo until both are in, then it plays out hit by hit.
        </Step>
        <Step n={3} title="Carry the bruises" color="#7a3ff2">
          Wins earn respect and rank. Every fight leaves bruises that cut your max health until they heal.
        </Step>
      </section>

      <section className="card-game-lg grid items-center gap-6 p-6 sm:grid-cols-[auto_1fr] sm:p-8" style={{ background: "#e9defd" }}>
        <div className="flex -space-x-4">
          {["cellar_rat", "ox", "quiet_mo", "vandal"].map((h) => (
            <FighterAvatar key={h} handle={h} size={56} />
          ))}
        </div>
        <div>
          <h2 className="game text-2xl">Chapters are invite-only</h2>
          <p className="mt-2 font-medium">
            Start a crew, write its house rules, and hand the invite code only to people you trust. Climb the chapter rankings
            together, and take on a new real-world assignment every week.
          </p>
        </div>
      </section>
    </div>
  );
}

function Step({ n, title, color, children }: { n: number; title: string; color: string; children: React.ReactNode }) {
  return (
    <div className="card-game p-5">
      <span
        className="game flex size-11 items-center justify-center rounded-full border-[3px] border-ink text-xl"
        style={{ background: color, color: color === "#ffd21f" ? "#000" : "#fff", boxShadow: "2px 2px 0 #000" }}
      >
        {n}
      </span>
      <h3 className="game mt-4 text-lg">{title}</h3>
      <p className="mt-1.5 font-medium text-muted">{children}</p>
    </div>
  );
}
