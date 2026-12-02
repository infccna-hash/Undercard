import { ActionForm, SubmitButton } from "@/components/action-form";
import { declareWarAction, respondWarAction } from "@/app/actions/social";
import type { Chapter, ChapterWar } from "@/lib/types";

/** Chapter wars on a chapter's page: the running war's scoreboard, waiting declarations, past results, and a declare form for leaders. */
export function WarPanel({
  chapter,
  wars,
  others,
  isLeader,
}: {
  chapter: Chapter;
  wars: ChapterWar[];
  others: Map<string, Pick<Chapter, "id" | "name" | "slug">>;
  isLeader: boolean;
}) {
  const open = wars.find((w) => w.status === "running" || w.status === "declared");
  const past = wars.filter((w) => w.status === "finished").slice(0, 5);
  const otherOf = (w: ChapterWar) => others.get(w.chapter_a === chapter.id ? w.chapter_b : w.chapter_a);
  const ours = (w: ChapterWar) => (w.chapter_a === chapter.id ? w.score_a : w.score_b);
  const theirs = (w: ChapterWar) => (w.chapter_a === chapter.id ? w.score_b : w.score_a);

  return (
    <section aria-labelledby="war">
      <h2 id="war" className="panel">Chapter war</h2>
      {open?.status === "running" ? (
        <div className="card-game-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-[3px] border-ink bg-ink px-4 py-2 text-paper">
            <p className="game text-base">At war with {otherOf(open)?.name}</p>
            <p className="text-xs font-bold">Ends {new Date(open.ends_at!).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC</p>
          </div>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 p-5 text-center">
            <div><p className="text-sm font-bold">{chapter.name}</p><p className="game text-5xl tabular-nums text-p1">{ours(open)}</p></div>
            <p className="game text-xl">vs</p>
            <div><p className="text-sm font-bold">{otherOf(open)?.name}</p><p className="game text-5xl tabular-nums text-p2">{theirs(open)}</p></div>
          </div>
          <p className="border-t-2 border-ink/10 px-4 py-2 text-sm font-medium">Every real fight against one of their members that you win scores a point. Go find one.</p>
        </div>
      ) : open?.status === "declared" ? (
        <div className="card-game p-4" style={{ background: "#ffe0e3" }}>
          {open.chapter_a === chapter.id ? (
            <p className="font-bold">War declared on {otherOf(open)?.name}. Waiting for their leader.</p>
          ) : (
            <>
              <p className="font-bold">{otherOf(open)?.name} declared war on {chapter.name}.</p>
              {isLeader ? (
                <div className="mt-3 flex gap-2">
                  <ActionForm action={respondWarAction}><input type="hidden" name="war_id" value={open.id} /><input type="hidden" name="answer" value="yes" /><SubmitButton pending="…">Accept: 48 hours</SubmitButton></ActionForm>
                  <ActionForm action={respondWarAction}><input type="hidden" name="war_id" value={open.id} /><input type="hidden" name="answer" value="no" /><SubmitButton variant="quiet" pending="…">Decline</SubmitButton></ActionForm>
                </div>
              ) : (
                <p className="mt-1 text-sm font-medium">Your leader decides.</p>
              )}
            </>
          )}
        </div>
      ) : isLeader && !chapter.is_house ? (
        <div className="card-game p-4">
          <p className="text-sm font-medium">Declare war on another chapter. If their leader accepts, it runs for 48 hours and every real fight between your members scores.</p>
          <ActionForm action={declareWarAction} className="mt-3 flex flex-wrap gap-2">
            <label htmlFor="war-slug" className="sr-only">Their chapter&apos;s address</label>
            <input id="war-slug" name="slug" required placeholder="their-chapter" autoCapitalize="off" className="field w-auto min-w-0 flex-1" />
            <SubmitButton pending="…">Declare war</SubmitButton>
          </ActionForm>
        </div>
      ) : (
        <p className="card-game p-4 text-sm font-medium">No war right now. Only the leader can declare one.</p>
      )}
      {past.length ? (
        <ul className="mt-3 space-y-1.5 text-sm font-medium">
          {past.map((w) => (
            <li key={w.id} className="flex items-center gap-2">
              <span className={`game rounded px-1.5 text-[0.65rem] ${w.winner_chapter === chapter.id ? "bg-win text-white" : w.winner_chapter ? "bg-p2 text-white" : "bg-line"}`}>
                {w.winner_chapter === chapter.id ? "Won" : w.winner_chapter ? "Lost" : "Level"}
              </span>
              {ours(w)}–{theirs(w)} against {otherOf(w)?.name ?? "a chapter"}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
