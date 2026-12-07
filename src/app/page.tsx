import Link from "next/link";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { WallPage } from "@/components/wall-page";
import { FighterAvatar, MoveToken } from "@/components/game-ui";
import { HealthBar } from "@/components/health-bar";
import { MoveCard } from "@/components/move-card";
import { ACTION_INFO, BASIC_ACTIONS, STYLES, STYLE_KEYS } from "@/lib/game/engine";

export default async function Home({ searchParams }: { searchParams: Promise<{ view?: string; before?: string }> }) {
  const { user, profile } = await getViewer();
  // Signed in, the home page is the club's wall.
  if (user) {
    if (!profile) redirect("/onboarding");
    const { view, before } = await searchParams;
    return <WallPage view={view} before={before} />;
  }

  return (
    <div className="space-y-16">
      <section className="grid items-center gap-10 pt-4 lg:grid-cols-[1.1fr_1fr]">
        <div className="min-w-0">
          <p className="chip mb-5 bg-volt px-3 py-1 text-sm">Invite-only fight club</p>
          <h1 className="display-pop text-[clamp(2.6rem,11.5vw,5.25rem)] lg:text-[clamp(3rem,6vw,5.25rem)]">Undercard</h1>
          <p className="mt-6 max-w-md text-xl font-medium leading-snug">
            Fight your friends one move at a time, like chess with fists. No dice, no luck: you see the whole ring, and the better plan wins.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/login?mode=signup" className="btn px-6 py-3.5 text-lg">Start fighting</Link>
            <Link href="/login" className="btn-quiet px-6 py-3.5 text-lg">Sign in</Link>
          </div>
        </div>

        {/* A fight in progress, as it looks in the game */}
        <div className="card-game-lg overflow-hidden" aria-label="Example fight">
          <div className="flex items-center justify-between border-b-[3px] border-ink bg-ink px-4 py-2 text-paper">
            <span className="game text-sm">Turn 9</span>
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
              <div className="mt-2 w-full"><HealthBar hp={43} maxHp={140} side="p2" label="Brick Jaw health" /></div>
            </div>
          </div>
          <div className="flex items-center justify-center gap-3 border-t-[3px] border-ink bg-volt-soft px-4 py-3">
            <MoveToken move="grapple" size={40} />
            <span
              className="slam game flex h-11 items-center px-4 text-lg"
              style={{
                background: "#ffd21f",
                clipPath: "polygon(8% 12%,30% 18%,40% 0,56% 16%,78% 4%,82% 26%,100% 30%,90% 50%,100% 72%,80% 76%,74% 100%,54% 84%,36% 98%,28% 78%,4% 86%,12% 62%,0 42%,14% 32%)",
              }}
            >
              Guard broken!
            </span>
            <MoveToken move="block" size={40} />
          </div>
          <p className="px-5 py-3 text-sm font-medium">Brick Jaw covered up on the ropes. Nightshift walked through the guard, tied him up, and he can&apos;t step back next turn.</p>
        </div>
      </section>

      <section aria-labelledby="hand">
        <h2 id="hand" className="panel">Your hand</h2>
        <p className="mb-8 max-w-xl text-lg font-medium">
          A ring seven squares wide. Two actions a turn: close the distance, cover up, break a guard, pin them on the
          ropes, set up a counter. Every action shows you exactly what it will do before you commit. Then they answer.
        </p>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-9">
          {BASIC_ACTIONS.map((m) => (
            <MoveCard key={m} move={m} compact />
          ))}
        </div>
      </section>

      <section aria-labelledby="styles">
        <h2 id="styles" className="panel">Pick a style</h2>
        <p className="mb-6 max-w-xl text-lg font-medium">
          Each style adds one signature move to your hand. Build momentum to surge for an extra action, and once a fight, set a secret trap for the move you think
          they&apos;ll make.
        </p>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {STYLE_KEYS.map((k) => (
            <li key={k} className="card-game flex items-start gap-3 p-4">
              <MoveToken move={STYLES[k].signature} size={40} />
              <div className="min-w-0">
                <p className="game text-lg">{STYLES[k].label}</p>
                <p className="text-sm font-bold text-bruise">{ACTION_INFO[STYLES[k].signature].label}</p>
                <p className="text-sm font-medium">{STYLES[k].blurb}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="how" className="grid gap-5 md:grid-cols-3">
        <h2 id="how" className="sr-only">How a fight works</h2>
        <Step n={1} title="Call someone out" color="#1a8cff">
          Challenge a fighter by handle. Fights are turn-based and asynchronous, so they can answer tonight or tomorrow.
        </Step>
        <Step n={2} title="Out-think them" color="#ffd21f">
          Turns alternate and the whole ring is on the table. No coin flips, no guessing: read the position, plan two turns ahead.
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
