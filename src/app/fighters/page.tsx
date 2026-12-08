import Link from "next/link";
import { BlitzFinder } from "@/components/blitz-finder";
import type { Metadata } from "next";
import { FighterPicker } from "@/components/fighter-picker";
import { FighterRow } from "@/components/fighter-row-card";
import { getT } from "@/lib/i18n/server";
import { requireFighter } from "@/lib/auth";
import { searchFighters, type FighterHit } from "@/lib/game/finder";
import { isOnline, onlineFighters } from "@/lib/game/presence";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Fighters" };

/** Everyone you can call out: search by handle or name, see who's around, challenge from the list. */
export default async function Fighters({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { profile: me } = await requireFighter();
  const q = ((await searchParams).q ?? "").slice(0, 30);
  const [results, around] = await Promise.all([searchFighters(me.id, q, 40), q ? Promise.resolve([]) : onlineFighters(me.id, 8)]);

  const ids = [...new Set([...results, ...around].map((p) => p.id))];
  const { data: rows } = ids.length
    ? await createAdminClient().from("chapter_members").select("user_id, chapters(name, slug)").in("user_id", ids)
    : { data: [] };
  const chapterOf = new Map(
    ((rows ?? []) as unknown as { user_id: string; chapters: { name: string; slug: string } | null }[]).map((r) => [r.user_id, r.chapters]),
  );
  const now = Date.now();
  const t = await getT();
  const rowLabels = { challenge: t("fighters.challenge"), quick: t("fighters.quick"), around: t("fighters.aroundNow"), profileOf: t("card.profileOf") };

  return (
    <div className="space-y-10">
      <header>
        <h1 className="display-pop text-5xl sm:text-6xl">{t("fighters.title")}</h1>
        <p className="mt-3 max-w-xl text-lg font-medium text-muted">{t("fighters.sub")}</p>
      </header>

      <BlitzFinder />

      <form action="/fighters" className="card-game flex flex-col gap-3 p-4 sm:flex-row sm:items-end" role="search">
        <div className="min-w-0 flex-1">
          <label htmlFor="q" className="label">{t("fighters.searchLabel")}</label>
          <FighterPicker id="q" name="q" required={false} defaultValue={q} placeholder={t("fighters.placeholder")} goToProfile />
        </div>
        <button className="btn px-5 py-2.5">{t("fighters.search")}</button>
        {q ? <Link href="/fighters" className="text-sm font-bold underline underline-offset-4 sm:self-center">{t("fighters.clear")}</Link> : null}
      </form>

      {around.length ? (
        <section aria-labelledby="around">
          <h2 id="around" className="panel">{t("fighters.around")}</h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {around.map((p) => (
              <FighterRow key={p.id} p={p as FighterHit} online chapter={chapterOf.get(p.id) ?? null} labels={rowLabels} />
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="all">
        <h2 id="all" className="panel">{q ? t("fighters.matching", { q }) : t("fighters.top")}</h2>
        {results.length ? (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {results.map((p) => (
              <FighterRow key={p.id} p={p} online={isOnline(p, now)} chapter={chapterOf.get(p.id) ?? null} labels={rowLabels} />
            ))}
          </ul>
        ) : (
          <p className="card-game p-4 font-medium">
            {q ? t("fighters.noMatch") : t("fighters.empty")}
          </p>
        )}
      </section>
    </div>
  );
}
