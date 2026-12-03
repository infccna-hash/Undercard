import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar, RankBadge } from "@/components/game-ui";
import { FighterPicker } from "@/components/fighter-picker";
import { challenge } from "@/app/actions/fights";
import { quickFight } from "@/app/actions/social";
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

  return (
    <div className="space-y-10">
      <header>
        <h1 className="display-pop text-5xl sm:text-6xl">Fighters</h1>
        <p className="mt-3 max-w-xl text-lg font-medium text-muted">Everyone in the club. Find someone, look at their record, call them out.</p>
      </header>

      <form action="/fighters" className="card-game flex flex-col gap-3 p-4 sm:flex-row sm:items-end" role="search">
        <div className="min-w-0 flex-1">
          <label htmlFor="q" className="label">Search by handle or name</label>
          <FighterPicker id="q" name="q" required={false} defaultValue={q} placeholder="Start typing…" goToProfile />
        </div>
        <button className="btn px-5 py-2.5">Search</button>
        {q ? <Link href="/fighters" className="text-sm font-bold underline underline-offset-4 sm:self-center">Clear</Link> : null}
      </form>

      {around.length ? (
        <section aria-labelledby="around">
          <h2 id="around" className="panel">Around now</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {around.map((p) => (
              <FighterRow key={p.id} p={p as FighterHit} online chapter={chapterOf.get(p.id) ?? null} />
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="all">
        <h2 id="all" className="panel">{q ? `Matching “${q}”` : "Most respected"}</h2>
        {results.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {results.map((p) => (
              <FighterRow key={p.id} p={p} online={isOnline(p, now)} chapter={chapterOf.get(p.id) ?? null} />
            ))}
          </ul>
        ) : (
          <p className="card-game p-4 font-medium">
            {q ? "Nobody by that handle or name. Check the spelling, or invite them to join." : "You're the first one here. Invite your friends."}
          </p>
        )}
      </section>
    </div>
  );
}

function FighterRow({ p, online, chapter }: { p: FighterHit; online: boolean; chapter: { name: string; slug: string } | null }) {
  return (
    <li className="card-game flex items-center gap-3 p-3">
      <Link href={`/fighters/${p.handle}`} className="relative shrink-0" aria-label={`${p.display_name ?? p.handle}'s profile`}>
        <FighterAvatar handle={p.handle} size={52} />
        {online ? <span title="Around now" className="absolute -bottom-1 -right-1 size-3.5 rounded-full border-2 border-ink" style={{ background: "#12a150" }} /> : null}
      </Link>
      <div className="min-w-0 flex-1">
        <Link href={`/fighters/${p.handle}`} className="game block truncate text-base hover:text-p2">{p.display_name ?? p.handle}</Link>
        <p className="truncate text-xs font-semibold text-muted">
          @{p.handle} · {p.wins}–{p.losses}
          {chapter ? <> · <Link href={`/chapters/${chapter.slug}`} className="underline underline-offset-2">{chapter.name}</Link></> : null}
        </p>
        <div className="mt-1"><RankBadge respect={p.respect} size="sm" /></div>
      </div>
      <div className="flex shrink-0 flex-col gap-1.5">
        <ActionForm action={challenge}>
          <input type="hidden" name="handle" value={p.handle} />
          <SubmitButton className="w-full px-3 py-1.5 text-sm" pending="…">Challenge</SubmitButton>
        </ActionForm>
        {online ? (
          <ActionForm action={quickFight}>
            <input type="hidden" name="handle" value={p.handle} />
            <SubmitButton variant="quiet" className="w-full px-3 py-1 text-xs" pending="…">Quick fight</SubmitButton>
          </ActionForm>
        ) : null}
      </div>
    </li>
  );
}
