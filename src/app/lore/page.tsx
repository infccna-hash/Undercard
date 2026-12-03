import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar, RankBadge } from "@/components/game-ui";
import { ChronicleList, LorePageCard, OrderBadge } from "@/components/cult-ui";
import { fightGhost } from "@/app/actions/daily";
import { requireFighter } from "@/lib/auth";
import { LEGEND_RULES, LORE_PAGES, orderRank, type LorePage } from "@/lib/cult";
import { name } from "@/lib/format";
import { profilesById } from "@/lib/queries";
import type { ChronicleEntry, Profile } from "@/lib/types";

export const metadata: Metadata = { title: "Lore" };

const TABS = [
  { key: "chronicle", label: "Chronicle" },
  { key: "unwritten", label: "The Unwritten" },
  { key: "hall", label: "The Hall" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export default async function Lore({ searchParams }: { searchParams: Promise<{ tab?: string; scope?: string }> }) {
  const sp = await searchParams;
  const tab: Tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as Tab) : "chronicle";
  const { supabase, profile: me } = await requireFighter();

  return (
    <div className="space-y-8">
      <header>
        <h1 className="display-pop text-5xl sm:text-6xl">Lore</h1>
        <p className="mt-3 max-w-2xl text-lg font-medium">
          What the club remembers. The Chronicle writes itself as things happen. The Unwritten is yours alone: pages you find
          by what you do in the ring. The Hall keeps the legends.
        </p>
      </header>

      <nav aria-label="Lore sections" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/lore?tab=${t.key}`}
            aria-current={tab === t.key ? "page" : undefined}
            className={`game rounded-xl border-[3px] border-ink px-3 py-1.5 text-sm ${tab === t.key ? "bg-volt" : "bg-card hover:bg-volt-soft"}`}
            style={{ boxShadow: tab === t.key ? "3px 3px 0 #000" : "2px 2px 0 #000" }}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "chronicle" ? <Chronicle supabase={supabase} me={me} scope={sp.scope === "chapter" ? "chapter" : "all"} /> : null}
      {tab === "unwritten" ? <Unwritten supabase={supabase} me={me} /> : null}
      {tab === "hall" ? <Hall supabase={supabase} me={me} /> : null}
    </div>
  );
}

type Sb = Awaited<ReturnType<typeof requireFighter>>["supabase"];

async function Chronicle({ supabase, me, scope }: { supabase: Sb; me: Profile; scope: "all" | "chapter" }) {
  const { data: membership } = await supabase.from("chapter_members").select("chapter_id").eq("user_id", me.id).maybeSingle();
  let q = supabase.from("chronicle").select("*").order("created_at", { ascending: false }).limit(60);
  if (scope === "chapter" && membership?.chapter_id) q = q.eq("chapter_id", membership.chapter_id);
  const { data } = await q;
  const entries = (data ?? []) as ChronicleEntry[];
  const people = await profilesById(supabase, entries.map((e) => e.subject_id));

  return (
    <section aria-labelledby="chronicle" className="max-w-3xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="chronicle" className="panel">The Chronicle</h2>
        {membership?.chapter_id ? (
          <div className="flex gap-1 text-sm font-bold">
            <Link href="/lore?tab=chronicle" className={`rounded-lg px-2 py-0.5 ${scope === "all" ? "bg-ink text-paper" : "hover:bg-volt-soft"}`}>Everyone</Link>
            <Link href="/lore?tab=chronicle&scope=chapter" className={`rounded-lg px-2 py-0.5 ${scope === "chapter" ? "bg-ink text-paper" : "hover:bg-volt-soft"}`}>My chapter</Link>
          </div>
        ) : null}
      </div>
      <ChronicleList entries={entries} people={people} />
    </section>
  );
}

async function Unwritten({ supabase, me }: { supabase: Sb; me: Profile }) {
  const { data } = await supabase.from("lore_unlocks").select("page, unlocked_at").eq("user_id", me.id);
  const found = new Map(((data ?? []) as { page: LorePage; unlocked_at: string }[]).map((r) => [r.page, r.unlocked_at]));
  const dayAgo = Date.now() - 24 * 3_600_000;

  return (
    <section aria-labelledby="unwritten">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="unwritten" className="panel">The Unwritten</h2>
          <p className="max-w-2xl font-medium">
            Nobody can show you these. Each page opens when you do the thing it hints at. Only you can see which pages you&apos;ve found.
          </p>
        </div>
        <p className="game text-2xl tabular-nums">{found.size} / {LORE_PAGES.length}</p>
      </div>
      <div className="grid items-start gap-4 md:grid-cols-2">
        {LORE_PAGES.map((p, i) => (
          <LorePageCard key={p} page={p} index={i} found={found.has(p)} isNew={!!found.get(p) && new Date(found.get(p)!).getTime() > dayAgo} />
        ))}
      </div>
    </section>
  );
}

async function Hall({ supabase, me }: { supabase: Sb; me: Profile }) {
  const [{ data: legendsData }, { count: myScars }] = await Promise.all([
    supabase.from("profiles").select("*").not("legend_at", "is", null).eq("is_house", false).order("legend_at", { ascending: true }).limit(60),
    supabase.from("scars").select("kind", { count: "exact", head: true }).eq("user_id", me.id),
  ]);
  const legends = (legendsData ?? []) as Profile[];
  const scars = myScars ?? 0;
  const standing = orderRank({ fought: me.wins + me.losses + me.draws > 0 || scars > 0, scars, wins: me.wins, legend: !!me.legend_at });
  const progress = [
    { label: "Wins against real fighters", have: me.wins, need: LEGEND_RULES.wins },
    { label: "Scars", have: scars, need: LEGEND_RULES.scars },
    { label: "Respect", have: me.respect, need: LEGEND_RULES.respect },
  ];

  return (
    <section aria-labelledby="hall" className="grid gap-8 lg:grid-cols-[1fr_20rem]">
      <div>
        <h2 id="hall" className="panel">The Hall</h2>
        <p className="mb-5 max-w-2xl font-medium">
          Legends never leave. Their ghosts stay here for good, fighting the way they always fought. Beat one and it goes in the Chronicle.
        </p>
        {legends.length ? (
          <ul className="grid gap-4 sm:grid-cols-2">
            {legends.map((l) => (
              <li key={l.id} className="card-game flex flex-col overflow-hidden">
                <div className="flex items-center gap-3 border-b-[3px] border-ink bg-volt-soft p-3">
                  <FighterAvatar handle={l.handle} face={l.avatar_style} size={56} legend />
                  <div className="min-w-0">
                    <Link href={`/fighters/${l.handle}`} className="game block truncate text-lg leading-tight hover:text-p2">{name(l)}</Link>
                    <div className="mt-1 flex flex-wrap gap-1.5"><RankBadge respect={l.respect} size="sm" /></div>
                  </div>
                </div>
                <div className="flex flex-1 flex-col gap-3 p-3">
                  {l.vow ? <p className="font-semibold leading-snug">“{l.vow}”</p> : <p className="text-sm font-medium text-muted">Never spoke a vow.</p>}
                  <p className="text-xs font-bold text-muted">
                    Legend since {new Date(l.legend_at!).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}. Record {l.wins}–{l.losses}–{l.draws}.
                  </p>
                  {l.id !== me.id ? (
                    <ActionForm action={fightGhost} className="mt-auto">
                      <input type="hidden" name="handle" value={l.handle} />
                      <SubmitButton className="w-full" pending="Stepping in…">Fight their ghost</SubmitButton>
                    </ActionForm>
                  ) : (
                    <p className="mt-auto text-sm font-bold">This is you.</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="card-game p-5 font-medium">The Hall is empty. The first legend hasn&apos;t been made yet. It could be you.</p>
        )}
      </div>

      <aside className="card-game h-fit p-4">
        <h3 className="game text-lg">Becoming a legend</h3>
        <div className="mt-2">
          <OrderBadge title={standing.title} meaning={standing.meaning} legend={!!me.legend_at} />
        </div>
        <ul className="mt-4 space-y-3">
          {progress.map((p) => {
            const pct = Math.min(1, p.have / p.need);
            return (
              <li key={p.label}>
                <div className="flex justify-between text-sm font-bold">
                  <span>{p.label}</span>
                  <span className="tabular-nums">{Math.min(p.have, p.need)} / {p.need}</span>
                </div>
                <div className="mt-1 h-3 overflow-hidden rounded border-2 border-ink bg-card">
                  <div className={`h-full ${pct >= 1 ? "bg-win" : "bg-volt"}`} style={{ width: `${pct * 100}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mt-4 text-xs font-medium text-muted">Hit all three and it happens the moment your next real fight ends. It can&apos;t be taken away.</p>
      </aside>
    </section>
  );
}
