import Link from "next/link";
import type { Metadata } from "next";
import { FighterAvatar, RankBadge } from "@/components/game-ui";
import { requireFighter } from "@/lib/auth";
import { name } from "@/lib/format";
import type { Profile } from "@/lib/types";
import { closeDueSeasons, previousSeason, seasonOf, seasonStandings } from "@/lib/game/seasons";
import { profilesById } from "@/lib/queries";

export const metadata: Metadata = { title: "Rankings" };

interface Standing { id: string; name: string; slug: string; members: number; total_respect: number; avg_respect: number }

const PODIUM = [
  { place: 2, height: "h-24", color: "#c9d3e3", order: "order-1" },
  { place: 1, height: "h-32", color: "#ffd21f", order: "order-2" },
  { place: 3, height: "h-16", color: "#f0a36b", order: "order-3" },
];

export default async function Leaderboard({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const view = (await searchParams).view === "all" ? "all" : "season";
  const { supabase, profile: me } = await requireFighter();
  if (view === "season") return <SeasonBoard me={me} supabase={supabase} />;
  const [{ data: fightersData }, { data: chapters }] = await Promise.all([
    supabase.from("profiles").select("*").eq("is_house", false).order("respect", { ascending: false }).limit(50),
    supabase.from("chapter_standings").select("*").gt("members", 0).order("avg_respect", { ascending: false }).limit(20),
  ]);
  const fighters = (fightersData as Profile[] | null) ?? [];
  const top = fighters.slice(0, 3);
  const rest = fighters.slice(3);

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_20rem]">
      <section aria-labelledby="fighters" className="min-w-0">
        <h1 id="fighters" className="display-pop text-5xl sm:text-6xl">Rankings</h1>
        <Tabs view="all" />

        {top.length ? (
          <ol className="mt-10 grid grid-cols-3 items-end gap-2 sm:gap-4" aria-label="Top three">
            {PODIUM.map((slot) => {
              const p = top[slot.place - 1];
              if (!p) return <li key={slot.place} className={slot.order} />;
              return (
                <li key={p.id} className={`${slot.order} flex min-w-0 flex-col items-center`}>
                  <FighterAvatar handle={p.handle} face={p.avatar_style} size={slot.place === 1 ? 84 : 64} />
                  <Link href={`/fighters/${p.handle}`} className="game mt-2 w-full truncate text-center text-sm hover:text-p2 sm:text-base">
                    {name(p)}
                  </Link>
                  <span className="mb-2 mt-1 text-xs font-bold tabular-nums">{p.respect}</span>
                  <div
                    className={`${slot.height} flex w-full items-start justify-center rounded-t-xl border-[3px] border-b-0 border-ink pt-2`}
                    style={{ background: slot.color }}
                  >
                    <span className="game text-3xl">{slot.place}</span>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : null}

        {rest.length ? (
          <ol start={4} className="card-game mt-0 divide-y-2 divide-ink/10 overflow-hidden">
            {rest.map((p, i) => (
              <li
                key={p.id}
                className={`flex items-center gap-3 px-3 py-2.5 ${p.id === me.id ? "bg-volt-soft" : ""}`}
              >
                <span className="game w-8 text-center text-lg text-muted">{i + 4}</span>
                <FighterAvatar handle={p.handle} face={p.avatar_style} size={36} />
                <span className="min-w-0 flex-1">
                  <Link href={`/fighters/${p.handle}`} className="block truncate font-bold hover:text-p2">{name(p)}</Link>
                  <span className="text-xs font-medium tabular-nums text-muted">{p.wins}–{p.losses}–{p.draws}</span>
                </span>
                <RankBadge respect={p.respect} size="sm" />
                <span className="game w-14 text-right tabular-nums">{p.respect}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {!fighters.length ? <p className="card-game mt-6 p-4 text-muted">No fighters yet.</p> : null}
      </section>

      <section aria-labelledby="chapters">
        <h2 id="chapters" className="panel">Chapters</h2>
        <p className="mb-3 text-sm font-medium text-muted">Ranked by average respect per member.</p>
        {chapters?.length ? (
          <ol className="card-game divide-y-2 divide-ink/10 overflow-hidden">
            {(chapters as Standing[]).map((c, i) => (
              <li key={c.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="game w-6 text-muted">{i + 1}</span>
                  <span className="min-w-0">
                    <Link href={`/chapters/${c.slug}`} className="block truncate font-bold hover:text-p2">{c.name}</Link>
                    <span className="text-xs font-medium text-muted">{c.members} {c.members === 1 ? "member" : "members"}</span>
                  </span>
                </span>
                <span className="game tabular-nums">{c.avg_respect}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="card-game p-4 font-medium text-muted">No chapters yet.</p>
        )}
      </section>
    </div>
  );
}

function Tabs({ view }: { view: "season" | "all" }) {
  const tab = (key: "season" | "all", label: string) => (
    <Link
      href={key === "season" ? "/leaderboard" : "/leaderboard?view=all"}
      aria-current={view === key ? "page" : undefined}
      className={`game rounded-xl border-[3px] border-ink px-3 py-1.5 text-sm ${view === key ? "bg-volt" : "bg-card hover:bg-volt-soft"}`}
      style={{ boxShadow: "2px 2px 0 #000" }}
    >
      {label}
    </Link>
  );
  return <nav aria-label="Ranking views" className="mt-4 flex gap-2">{tab("season", "This season")}{tab("all", "All time")}</nav>;
}

async function SeasonBoard({ me, supabase }: { me: Profile; supabase: Awaited<ReturnType<typeof requireFighter>>["supabase"] }) {
  await closeDueSeasons();
  const season = seasonOf();
  const last = previousSeason();
  const [rows, { data: awards }] = await Promise.all([
    seasonStandings(season, 50),
    supabase.from("season_awards").select("*").eq("season", last.key).order("place", { ascending: true }),
  ]);
  const people = await profilesById(supabase, [...rows.map((r) => r.user_id), ...(awards ?? []).map((a) => a.user_id as string)]);
  const daysLeft = Math.max(1, Math.ceil((season.end.getTime() - Date.now()) / 86_400_000));
  return (
    <div className="space-y-8">
      <header>
        <h1 className="display-pop text-5xl sm:text-6xl">Rankings</h1>
        <Tabs view="season" />
        <p className="mt-4 max-w-2xl font-medium">
          The {season.label} season: respect gained in real fights this month. Everyone started level on the 1st.
          {" "}{daysLeft} {daysLeft === 1 ? "day" : "days"} left; the top three go in the Chronicle.
        </p>
      </header>

      {awards?.length ? (
        <section aria-labelledby="last" className="card-game flex flex-wrap items-center gap-4 p-4" style={{ background: "#fff4c2" }}>
          <h2 id="last" className="game text-base">{last.label}</h2>
          {awards.map((a) => {
            const p = people.get(a.user_id as string);
            return (
              <Link key={a.place as number} href={`/fighters/${p?.handle}`} className="flex items-center gap-2 font-bold hover:text-p2">
                <span className="game text-lg">#{a.place as number}</span>
                {p ? <FighterAvatar handle={p.handle} face={p.avatar_style} size={28} /> : null}
                {name(p)}
              </Link>
            );
          })}
        </section>
      ) : null}

      {rows.length ? (
        <ol className="card-game divide-y-2 divide-ink/10 overflow-hidden">
          {rows.map((r, i) => {
            const p = people.get(r.user_id);
            if (!p) return null;
            return (
              <li key={r.user_id} className={`flex items-center gap-3 px-3 py-2.5 ${p.id === me.id ? "bg-volt-soft" : ""}`}>
                <span className={`game w-8 text-center text-lg ${i < 3 ? "text-ink" : "text-muted"}`}>{i + 1}</span>
                <FighterAvatar handle={p.handle} face={p.avatar_style} size={36} legend={!!p.legend_at} />
                <span className="min-w-0 flex-1">
                  <Link href={`/fighters/${p.handle}`} className="block truncate font-bold hover:text-p2">{name(p)}</Link>
                  <span className="text-xs font-medium tabular-nums text-muted">{r.wins} wins from {r.fights}</span>
                </span>
                <span className={`game w-16 text-right tabular-nums ${r.gained >= 0 ? "text-win" : "text-blood"}`}>{r.gained >= 0 ? `+${r.gained}` : r.gained}</span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="card-game p-5 font-medium">Nobody has fought a real fight this month yet. The first win puts you on top.</p>
      )}
    </div>
  );
}
