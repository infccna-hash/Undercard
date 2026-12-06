import Link from "next/link";
import type { Metadata } from "next";
import { requireFighter } from "@/lib/auth";
import { fightsFor, lockedInFightIds, profilesById } from "@/lib/queries";
import { FightRow } from "@/components/fight-row";
import { FighterAvatar } from "@/components/game-ui";
import { HealthBar } from "@/components/health-bar";
import { name, timeAgo } from "@/lib/format";
import { isWalkout, ringsideOrder, walkerOf } from "@/lib/game/floor";
import type { Fight, Profile } from "@/lib/types";

export const metadata: Metadata = { title: "The Floor" };

/**
 * The Floor: every fight that isn't over yet. Yours first (who's waiting on
 * whom), then everyone else's live fights to watch and call, then the real
 * fights someone walked out of this week.
 */
export default async function Floor() {
  const { supabase, profile: me } = await requireFighter();
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();

  const mineAll = (await fightsFor(supabase, me.id)).filter((f) => !(f.mode === "ghost" && f.opponent_id === me.id));
  const [locked, { data: liveData }, { data: walkData }] = await Promise.all([
    lockedInFightIds(supabase, mineAll, me.id),
    supabase
      .from("fights")
      .select("*")
      .eq("status", "active")
      .in("mode", ["live", "card"])
      .gt("last_action_at", new Date(Date.now() - 6 * 3_600_000).toISOString())
      .order("last_action_at", { ascending: false })
      .limit(40),
    supabase
      .from("fights")
      .select("*")
      .eq("status", "finished")
      .eq("end_reason", "forfeit")
      .in("mode", ["live", "card"])
      .gt("finished_at", weekAgo)
      .order("finished_at", { ascending: false })
      .limit(20),
  ]);

  const active = mineAll.filter((f) => f.status === "active");
  const yourMove = active.filter((f) => !locked.has(f.id));
  const theirMove = active.filter((f) => locked.has(f.id));
  const incoming = mineAll.filter((f) => f.status === "pending" && f.opponent_id === me.id);
  const outgoing = mineAll.filter((f) => f.status === "pending" && f.challenger_id === me.id);
  const ringside = ringsideOrder(((liveData ?? []) as Fight[]).filter((f) => f.challenger_id !== me.id && f.opponent_id !== me.id));
  const walkouts = ((walkData ?? []) as Fight[]).filter(isWalkout);

  const people = await profilesById(
    supabase,
    [...mineAll, ...ringside, ...walkouts].flatMap((f) => [f.challenger_id, f.opponent_id]),
  );

  return (
    <div className="space-y-10">
      <header>
        <h1 className="display-pop text-5xl sm:text-6xl">The Floor</h1>
        <p className="mt-3 max-w-2xl font-medium text-muted">
          Every fight that isn&apos;t over yet. Yours first, then everyone else&apos;s to watch and call, then the ones somebody walked out of.
        </p>
      </header>

      <Section id="floor-yours" title="Your move" count={yourMove.length} hot>
        {yourMove.length ? (
          <ul className="space-y-3">{yourMove.map((f) => <FightRow key={f.id} fight={f} viewerId={me.id} people={people} />)}</ul>
        ) : (
          <Empty>
            Nobody is waiting on you. <Link href="/fighters" className="btn-link text-ink">Call someone out</Link>.
          </Empty>
        )}
      </Section>

      {incoming.length ? (
        <Section id="floor-called" title="Called out" count={incoming.length} hot>
          <ul className="space-y-3">
            {incoming.map((f) => (
              <FightRow key={f.id} fight={f} viewerId={me.id} people={people} note={<Link href="/dashboard" className="btn-link text-ink">Answer it</Link>} />
            ))}
          </ul>
        </Section>
      ) : null}

      {theirMove.length || outgoing.length ? (
        <Section id="floor-waiting" title="Waiting on them" count={theirMove.length + outgoing.length}>
          <ul className="space-y-3">
            {[...theirMove, ...outgoing].map((f) => <FightRow key={f.id} fight={f} viewerId={me.id} people={people} />)}
          </ul>
        </Section>
      ) : null}

      <Section id="floor-ringside" title="Ringside" count={ringside.length}>
        {ringside.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {ringside.map((f) => <RingsideCard key={f.id} fight={f} people={people} />)}
          </ul>
        ) : (
          <Empty>No real fights going right now. The Basement is always open.</Empty>
        )}
      </Section>

      <Section id="floor-walked" title="Walked out this week" count={walkouts.length}>
        {walkouts.length ? (
          <ul className="space-y-2">
            {walkouts.map((f) => {
              const walker = people.get(walkerOf(f) ?? "");
              return (
                <li key={f.id}>
                  <Link href={`/r/${f.id}`} className="card-game flex flex-wrap items-center gap-x-3 gap-y-1 p-3 hover:bg-volt-soft">
                    <FighterAvatar handle={walker?.handle ?? "?"} face={walker?.avatar_style} size={30} />
                    <span className="min-w-0 flex-1 font-medium">
                      <span className="font-bold">{name(walker)}</span> walked out on {name(people.get(f.winner_id ?? ""))} on turn {f.current_round}.
                    </span>
                    <span className="text-xs font-bold text-muted">{f.finished_at ? timeAgo(f.finished_at) : ""}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>Nobody walked out this week.</Empty>
        )}
      </Section>
    </div>
  );
}

function RingsideCard({ fight: f, people }: { fight: Fight; people: Map<string, Profile> }) {
  const a = people.get(f.challenger_id);
  const b = people.get(f.opponent_id);
  return (
    <li>
      <Link href={`/fights/${f.id}`} className="card-game block space-y-2 p-3 hover:bg-volt-soft">
        <div className="flex items-center gap-2">
          <FighterAvatar handle={a?.handle ?? "?"} face={a?.avatar_style} size={30} side="p1" />
          <span className="min-w-0 flex-1 truncate font-bold">{name(a)}</span>
          <span className="game shrink-0 text-xs">vs</span>
          <span className="min-w-0 flex-1 truncate text-right font-bold">{name(b)}</span>
          <FighterAvatar handle={b?.handle ?? "?"} face={b?.avatar_style} size={30} side="p2" />
        </div>
        {f.a_hp !== null && f.a_max_hp && f.b_hp !== null && f.b_max_hp ? (
          <div className="grid grid-cols-2 gap-3">
            <HealthBar hp={f.a_hp} maxHp={f.a_max_hp} side="p1" label={`${name(a)} health`} />
            <HealthBar hp={f.b_hp} maxHp={f.b_max_hp} side="p2" label={`${name(b)} health`} />
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <span className="chip bg-volt text-xs">Turn {f.current_round}: call it</span>
          {f.quick ? <span className="chip bg-p2 text-xs text-white">Quick</span> : null}
          {f.mode === "card" ? <span className="chip text-xs">Fight card</span> : null}
        </div>
      </Link>
    </li>
  );
}

function Section({ id, title, count, hot, children }: { id: string; title: string; count: number; hot?: boolean; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="panel">
        {title}
        {count ? <span className={`rounded-md px-1.5 text-sm ${hot ? "bg-p2 text-white" : "bg-line"}`}>{count}</span> : null}
      </h2>
      {children}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="card-game p-4 font-medium text-muted">{children}</p>;
}
