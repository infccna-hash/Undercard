import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar } from "@/components/game-ui";
import { quickFight } from "@/app/actions/social";
import { WEEKLY_RULES, type RuleKey } from "@/lib/game/engine";
import { name } from "@/lib/format";
import type { Fight, Profile } from "@/lib/types";

/** This week's rule, with how long it has left. The rotation is retired, so a standard week shows nothing. */
export function RuleBanner({ rule, endsInDays }: { rule: RuleKey; endsInDays: number }) {
  if (rule === "standard") return null;
  const r = WEEKLY_RULES[rule];
  return (
    <section aria-label="This week's rule" className="card-game flex flex-col overflow-hidden sm:flex-row sm:items-center">
      <div className="flex items-center justify-between gap-2 bg-bruise px-4 py-2 text-white sm:self-stretch sm:py-3">
        <span className="game text-sm">This week</span>
        <span className="text-xs font-bold sm:hidden">{endsInDays <= 1 ? "Changes tomorrow" : `Changes in ${endsInDays} days`}</span>
      </div>
      <div className="min-w-0 flex-1 px-4 py-2.5">
        <p className="game text-lg leading-tight">{r.label}</p>
        <p className="text-sm font-medium">{r.blurb}</p>
      </div>
      <span className="mr-4 hidden text-xs font-bold text-muted sm:block">{endsInDays <= 1 ? "Changes tomorrow" : `Changes in ${endsInDays} days`}</span>
    </section>
  );
}

/** Fighters who are around right now: one tap for a blitz fight. */
export function OnlineNow({ fighters }: { fighters: Profile[] }) {
  return (
    <section aria-labelledby="online" className="card-game overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b-[3px] border-ink bg-win px-4 py-2.5 text-white">
        <h2 id="online" className="game text-lg">In the gym now</h2>
        <span className="flex items-center gap-1.5 text-xs font-bold"><span className="size-2 animate-pulse rounded-full bg-white" />{fighters.length}</span>
      </div>
      {fighters.length ? (
        <ul className="divide-y-2 divide-ink/10">
          {fighters.slice(0, 6).map((f) => (
            <li key={f.id} className="flex items-center gap-2 px-3 py-2">
              <Link href={`/fighters/${f.handle}`} className="flex min-w-0 flex-1 items-center gap-2">
                <FighterAvatar handle={f.handle} face={f.avatar_style} size={32} legend={!!f.legend_at} />
                <span className="truncate font-bold">{name(f)}</span>
              </Link>
              <ActionForm action={quickFight}>
                <input type="hidden" name="handle" value={f.handle} />
                <SubmitButton pending="…" className="px-2.5 py-1 text-xs" title="45 seconds a turn">Blitz</SubmitButton>
              </ActionForm>
            </li>
          ))}
        </ul>
      ) : (
        <p className="p-4 text-sm font-medium">Nobody else is around right now. Fight a ghost, or call someone out and they&apos;ll get a notification.</p>
      )}
    </section>
  );
}

/** Real fights happening now that you can watch and call. */
export function LiveNow({ fights, people }: { fights: Fight[]; people: Map<string, Profile> }) {
  if (!fights.length) return null;
  return (
    <section aria-labelledby="live-now">
      <h2 id="live-now" className="panel">Live now <span className="rounded-md bg-p2 px-1.5 text-sm text-white">{fights.length}</span></h2>
      <ul className="space-y-3">
        {fights.map((f) => (
          <li key={f.id}>
            <Link href={`/fights/${f.id}`} className="card-game flex flex-wrap items-center gap-x-3 gap-y-2 p-3 hover:bg-volt-soft">
              <span className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:flex-1">
                <FighterAvatar handle={people.get(f.challenger_id)?.handle ?? "?"} face={people.get(f.challenger_id)?.avatar_style} size={34} side="p1" />
                <span className="min-w-0 truncate font-bold">{name(people.get(f.challenger_id))}</span>
                <span className="game shrink-0 text-xs">vs</span>
                <span className="min-w-0 truncate font-bold">{name(people.get(f.opponent_id))}</span>
                <FighterAvatar handle={people.get(f.opponent_id)?.handle ?? "?"} face={people.get(f.opponent_id)?.avatar_style} size={34} side="p2" />
              </span>
              <span className="chip shrink-0 bg-volt text-xs">Turn {f.current_round}: call it</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Where you stand this month. */
export function SeasonCard({ label, place, gained, fights, daysLeft }: { label: string; place: number | null; gained: number; fights: number; daysLeft: number }) {
  return (
    <section aria-labelledby="season" className="card-game p-4">
      <h2 id="season" className="game text-lg leading-tight">{label} season</h2>
      <p className="text-xs font-bold text-muted">{daysLeft} {daysLeft === 1 ? "day" : "days"} left</p>
      {fights ? (
        <p className="mt-2 font-medium">
          <span className="game text-3xl tabular-nums">#{place ?? "–"}</span>{" "}
          <span className="font-bold">{gained >= 0 ? `+${gained}` : gained} respect</span> from {fights} real {fights === 1 ? "fight" : "fights"}.
        </p>
      ) : (
        <p className="mt-2 text-sm font-medium">No real fights this month yet. Everyone starts the month level.</p>
      )}
      <Link href="/leaderboard" className="mt-2 inline-block text-sm font-bold underline decoration-2 underline-offset-4 hover:text-p2">Season standings</Link>
    </section>
  );
}
