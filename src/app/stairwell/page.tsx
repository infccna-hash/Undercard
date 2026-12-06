import Link from "next/link";
import type { Metadata } from "next";
import { requireFighter } from "@/lib/auth";
import { profilesById } from "@/lib/queries";
import { FighterAvatar } from "@/components/game-ui";
import { ChronicleList } from "@/components/cult-ui";
import { name, timeAgo } from "@/lib/format";
import { markableFights, type Mark, type MarkAnswer } from "@/lib/game/stairwell";
import { CAPTIONS, FADE_DAYS, GRADE_LABEL, CARVE_AT } from "@/lib/game/stairwell-rules";
import type { ChronicleEntry } from "@/lib/types";

export const metadata: Metadata = { title: "The Stairwell" };

/**
 * The club's wall. Every mark is a turn somebody played, frozen before they
 * moved, with one line from a fixed list. Answer it with what you'd have done.
 * Marks fade after a week unless enough fighters answer them.
 */
export default async function Stairwell({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { supabase, profile: me } = await requireFighter();
  const { view } = await searchParams;
  const { data: membership } = await supabase.from("chapter_members").select("chapter_id").eq("user_id", me.id).maybeSingle();
  const chapterId = (membership?.chapter_id as string | undefined) ?? null;
  const chapterView = view === "chapter" && !!chapterId;
  const since = new Date(Date.now() - FADE_DAYS * 86_400_000).toISOString();

  let marksQ = supabase.from("marks").select("*").gt("created_at", since).order("created_at", { ascending: false }).limit(40);
  if (chapterView) marksQ = marksQ.eq("chapter_id", chapterId);
  const [{ data: markRows }, { data: carvedRows }, { data: chronRows }, fights] = await Promise.all([
    marksQ,
    supabase.from("marks").select("*").gt("carved_at", new Date(Date.now() - 86_400_000).toISOString()).order("carved_at", { ascending: false }).limit(5),
    supabase.from("chronicle").select("*").gt("created_at", since).order("created_at", { ascending: false }).limit(8),
    markableFights(me.id, 6),
  ]);
  const carved = (carvedRows ?? []) as Mark[];
  const pinned = new Set(carved.map((m) => m.id));
  const marks = [...carved, ...((markRows ?? []) as Mark[]).filter((m) => !pinned.has(m.id))];
  const ids = marks.map((m) => m.id);
  const { data: answerRows } = ids.length ? await supabase.from("mark_answers").select("*").in("mark_id", ids) : { data: [] };
  const answers = (answerRows ?? []) as MarkAnswer[];
  const chronicle = (chronRows ?? []) as ChronicleEntry[];
  const people = await profilesById(supabase, [
    ...marks.flatMap((m) => [m.author_id, m.setup.opponent_id]),
    ...chronicle.flatMap((c) => [c.subject_id, c.other_id ?? ""]),
    ...fights.flatMap((f) => [f.challenger_id, f.opponent_id]),
  ]);

  return (
    <div className="space-y-10">
      <header>
        <h1 className="display-pop text-5xl sm:text-6xl">The Stairwell</h1>
        <p className="mt-3 max-w-2xl font-medium text-muted">
          Every mark on this wall is a turn somebody played, frozen before they moved. Answer it with what you&apos;d have done and the
          engine grades you. A mark fades after {FADE_DAYS} days unless {CARVE_AT} fighters answer it. Then it&apos;s carved.
        </p>
        <nav className="mt-4 flex gap-2 text-sm font-bold" aria-label="Which wall">
          <Link href="/stairwell" className={`chip ${!chapterView ? "bg-volt" : ""}`}>The whole club</Link>
          {chapterId ? <Link href="/stairwell?view=chapter" className={`chip ${chapterView ? "bg-volt" : ""}`}>My chapter</Link> : null}
        </nav>
      </header>

      <section aria-labelledby="marks">
        <h2 id="marks" className="panel">On the wall</h2>
        {marks.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {marks.map((m) => {
              const author = people.get(m.author_id);
              const theirs = answers.filter((a) => a.mark_id === m.id);
              const mine = theirs.find((a) => a.fighter_id === me.id);
              return (
                <li key={m.id}>
                  <Link href={`/stairwell/${m.id}`} className={`card-game block h-full space-y-2 p-3 hover:bg-volt-soft ${m.carved_at ? "border-volt" : ""}`}>
                    <div className="flex items-center gap-2">
                      <FighterAvatar handle={author?.handle ?? "?"} face={author?.avatar_style} size={30} />
                      <span className="min-w-0 flex-1 truncate font-bold">{name(author)}</span>
                      <span className="text-xs font-bold text-muted">{timeAgo(m.created_at)}</span>
                    </div>
                    <p className="game text-lg leading-tight">&ldquo;{CAPTIONS[m.caption]}&rdquo;</p>
                    <p className="text-sm font-medium text-muted">
                      Turn {m.turn} against {name(people.get(m.setup.opponent_id))}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {m.carved_at ? <span className="chip bg-volt text-xs">Carved</span> : null}
                      <span className="chip text-xs">{theirs.length} {theirs.length === 1 ? "answer" : "answers"}</span>
                      {mine ? <span className="chip bg-ink text-xs text-paper">You: {GRADE_LABEL[mine.grade]}</span> : m.author_id !== me.id ? <span className="chip bg-p2 text-xs text-white">Answer it</span> : null}
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="card-game p-4 font-medium text-muted">The wall is bare. Leave the first mark.</p>
        )}
      </section>

      <section aria-labelledby="leave">
        <h2 id="leave" className="panel">Leave a mark</h2>
        {fights.length ? (
          <ul className="space-y-2">
            {fights.map((f) => {
              const them = people.get(f.challenger_id === me.id ? f.opponent_id : f.challenger_id);
              const won = f.winner_id === me.id;
              return (
                <li key={f.id}>
                  <Link href={`/stairwell/new?fight=${f.id}`} className="card-game flex flex-wrap items-center gap-3 p-3 hover:bg-volt-soft">
                    <FighterAvatar handle={them?.handle ?? "?"} face={them?.avatar_style} size={30} />
                    <span className="min-w-0 flex-1 font-medium">
                      {won ? "Beat" : f.winner_id ? "Lost to" : "Drew with"} <span className="font-bold">{name(them)}</span>
                    </span>
                    <span className="text-xs font-bold text-muted">{f.finished_at ? timeAgo(f.finished_at) : ""}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="card-game p-4 font-medium text-muted">
            Finish a fight first. <Link href="/gym" className="btn-link text-ink">The Basement is open</Link>.
          </p>
        )}
      </section>

      {chronicle.length ? (
        <section aria-labelledby="house">
          <h2 id="house" className="panel">The house writes too</h2>
          <ChronicleList entries={chronicle} people={people} />
        </section>
      ) : null}
    </div>
  );
}
