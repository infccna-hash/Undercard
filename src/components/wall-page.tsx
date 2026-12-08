import Link from "next/link";
import { requireFighter } from "@/lib/auth";
import { profilesById } from "@/lib/queries";
import { ago, name } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";
import { FighterAvatar } from "@/components/game-ui";
import { OrbitPost } from "@/components/orbit-post";
import { WallComposer } from "@/components/wall-composer";
import { FirstNightTop } from "@/components/first-night-ui";
import { TodayBox } from "@/components/today-box";
import { ChronicleList } from "@/components/cult-ui";
import type { ChronicleEntry } from "@/lib/types";
import { isModerator } from "@/lib/game/moderation";
import { markableFights } from "@/lib/game/stairwell";
import { CAPTIONS, GRADE_LABEL } from "@/lib/game/stairwell-rules";
import { wallFor } from "@/lib/game/wall";

/**
 * The club's wall, and the home page once you're signed in. Anyone can say
 * something; every post (a few words, or a fight turn frozen from the
 * Stairwell) takes comments and the crowd's reactions. Each post is drawn as
 * a circle with its comments orbiting it (components/orbit-post). The newest
 * lines of the Chronicle sit on the wall too, so the club's history and its
 * talk live in one feed.
 */
export async function WallPage({ view, before }: { view?: string; before?: string }) {
  const { supabase, profile: me } = await requireFighter();
  const { data: membership } = await supabase.from("chapter_members").select("chapter_id").eq("user_id", me.id).maybeSingle();
  const chapterId = (membership?.chapter_id as string | undefined) ?? null;
  const chapterView = view === "chapter" && !!chapterId;
  const validBefore = before && !Number.isNaN(Date.parse(before)) ? before : null;

  let chronicleQ = supabase.from("chronicle").select("*").order("created_at", { ascending: false }).limit(3);
  if (chapterView) chronicleQ = chronicleQ.eq("chapter_id", chapterId);
  const [{ posts, older }, fights, { data: chronicleRows }] = await Promise.all([
    wallFor(me, { chapterId: chapterView ? chapterId : null, before: validBefore }),
    markableFights(me.id, 6),
    validBefore ? Promise.resolve({ data: [] }) : chronicleQ,
  ]);
  const chronicle = (chronicleRows ?? []) as ChronicleEntry[];
  const people = await profilesById(supabase, [
    ...posts.flatMap((p) => [p.post.author_id, p.mark?.setup.opponent_id ?? "", ...p.comments.map((c) => c.author_id)]),
    ...fights.flatMap((f) => [f.challenger_id, f.opponent_id]),
    ...chronicle.map((e) => e.subject_id),
  ].filter(Boolean));
  const person = (id: string) => {
    const p = people.get(id);
    return { handle: p?.handle ?? "?", name: name(p), face: p?.avatar_style ?? null };
  };
  const mod = isModerator(me);
  const now = Date.now();
  const t = await getT();
  const timeAgo = (iso: string, at: number) => ago(t.locale, iso, at);
  const viewQs = chapterView ? "view=chapter&" : "";

  return (
    <div className="space-y-6">
      <FirstNightTop me={me} />
      {!validBefore && !chapterView ? <TodayBox supabase={supabase} me={me} /> : null}

      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="display-pop text-[clamp(2.1rem,10vw,3.75rem)]">{t("wall.title")}</h1>
          <p className="mt-1 font-medium text-muted">{t("wall.sub")}</p>
        </div>
        <nav className="flex gap-2 text-sm font-bold" aria-label={t("wall.which")}>
          <Link href="/" className={`chip ${!chapterView ? "bg-volt" : ""}`}>{t("wall.club")}</Link>
          {chapterId ? <Link href="/?view=chapter" className={`chip ${chapterView ? "bg-volt" : ""}`}>{t("wall.chapter")}</Link> : null}
        </nav>
      </header>

      <WallComposer>
        {fights.length ? (
          <details className="group">
            <summary className="btn-quiet cursor-pointer list-none px-3 py-2 text-sm">{t("wall.postTurn")}</summary>
            <ul className="mt-2 space-y-1.5">
              {fights.map((f) => {
                const them = people.get(f.challenger_id === me.id ? f.opponent_id : f.challenger_id);
                return (
                  <li key={f.id}>
                    <Link href={`/stairwell/new?fight=${f.id}`} className="flex items-center gap-2 rounded-lg border-2 border-ink px-2 py-1.5 text-sm font-medium hover:bg-volt-soft">
                      <FighterAvatar handle={them?.handle ?? "?"} face={them?.avatar_style} size={24} />
                      <span className="min-w-0 flex-1 truncate">
                        {rich(t(f.winner_id === me.id ? "wall.beat" : f.winner_id ? "wall.lostTo" : "wall.drew", { name: name(them) }), [(s) => <b>{s}</b>])}
                      </span>
                      <span className="text-xs text-muted">{f.finished_at ? timeAgo(f.finished_at, now) : ""}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </details>
        ) : null}
      </WallComposer>

      {chronicle.length ? (
        <section aria-labelledby="wall-chronicle" className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="wall-chronicle" className="panel">{t("wall.chronicle")}</h2>
            <Link href={chapterView ? "/lore?tab=chronicle&scope=chapter" : "/lore?tab=chronicle"} className="text-sm font-bold underline underline-offset-4 hover:text-p2">{t("wall.allChronicle")}</Link>
          </div>
          <ChronicleList entries={chronicle} people={people} now={now} />
        </section>
      ) : null}

      {posts.length ? (
        <div className="grid gap-5 [grid-template-columns:repeat(auto-fill,minmax(min(20rem,100%),1fr))]">
          {posts.map((p) => {
            return (
              <OrbitPost
                key={p.post.id}
                postId={p.post.id}
                author={person(p.post.author_id)}
                body={p.post.body}
                ago={timeAgo(p.post.created_at, now)}
                mark={p.mark ? {
                  href: `/stairwell/${p.mark.id}`,
                  caption: CAPTIONS[p.mark.caption],
                  turn: p.mark.turn,
                  opponent: name(people.get(p.mark.setup.opponent_id)),
                  answers: p.answers,
                  answered: p.myGrade ? GRADE_LABEL[p.myGrade] : null,
                  isAuthor: p.mark.author_id === me.id,
                  carved: !!p.mark.carved_at,
                } : null}
                comments={p.comments.map((c) => ({
                  id: c.id, author: person(c.author_id), body: c.body, ago: timeAgo(c.created_at, now), tally: c.tally, mine: c.mine, own: c.author_id === me.id,
                }))}
                commentsOpen={p.commentsOpen}
                tally={p.tally}
                mine={p.mine}
                own={p.post.author_id === me.id}
                moderator={mod}
              />
            );
          })}
        </div>
      ) : (
        <p className="card-game p-5 font-medium text-muted">
          {validBefore ? t("wall.nothingOlder") : t("wall.bare")}
        </p>
      )}

      <nav className="flex justify-center gap-3" aria-label={t("wall.olderNav")}>
        {validBefore ? <Link href={chapterView ? "/?view=chapter" : "/"} className="btn-quiet px-4 py-2 text-sm">{t("wall.newest")}</Link> : null}
        {older ? <Link href={`/?${viewQs}before=${encodeURIComponent(older)}`} className="btn-quiet px-4 py-2 text-sm">{t("wall.older")}</Link> : null}
      </nav>
    </div>
  );
}
