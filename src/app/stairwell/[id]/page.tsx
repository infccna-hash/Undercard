import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireFighter } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";
import type { Key } from "@/lib/i18n/dict";
import { FightStage } from "@/components/arena/turn-planner";
import { Arena, type ArenaFighter } from "@/components/arena/arena";
import { FighterAvatar } from "@/components/game-ui";
import { answerMarkMove } from "@/app/actions/stairwell";
import { markEdges, type Mark, type MarkAnswer } from "@/lib/game/stairwell";
import { CAPTIONS, GRADE_LABEL, gradePlan, isFaded } from "@/lib/game/stairwell-rules";
import { playTurn, type Action, type Board } from "@/lib/game/ring";
import type { ArenaStep } from "@/lib/game/steps";
import { profilesById } from "@/lib/queries";
import { name, timeAgo } from "@/lib/format";

export const metadata: Metadata = { title: "A mark on the wall" };

function stepsOf(b: Board, plan: Action[], edges: ReturnType<typeof markEdges>): { steps: ArenaStep[]; after: Board } {
  const me = b.toMove;
  const t = playTurn(b, plan, edges[me], edges[me === "a" ? "b" : "a"]);
  return { after: t.after, steps: t.steps.map((s, i) => ({
    round: b.turn * 10 + i, turn: b.turn, beat: i + 1, actor: s.side, action: s.action, damage: s.damage,
    tags: s.tags.map((x) => ({ ...x, side: s.side })), narration: s.narration, board: s.after,
  })) };
}

export default async function MarkPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, profile: me } = await requireFighter();
  const t = await getT();
  const { data: row } = await supabase.from("marks").select("*").eq("id", id).maybeSingle();
  if (!row) notFound();
  const mark = row as Mark;
  const { data: answerRows } = await supabase.from("mark_answers").select("*").eq("mark_id", mark.id).order("created_at", { ascending: true });
  const answers = (answerRows ?? []) as MarkAnswer[];
  const people = await profilesById(supabase, [mark.author_id, mark.setup.opponent_id, ...answers.map((a) => a.fighter_id)]);
  const author = people.get(mark.author_id);
  const opponent = people.get(mark.setup.opponent_id);
  const edges = markEdges(mark);
  const side = mark.side;
  const other = side === "a" ? "b" : "a";
  const mine = answers.find((a) => a.fighter_id === me.id);
  const isAuthor = mark.author_id === me.id;
  const reveal = isAuthor || !!mine;
  const acts = (p: readonly Action[]) => p.map((a) => t(`act.${a}` as Key)).join(" + ");

  const solver: ArenaFighter = isAuthor
    ? { handle: author?.handle ?? "?", name: name(author), respect: author?.respect ?? 0, skills: mark.setup[`${side}_skills`], isYou: true, avatar_style: author?.avatar_style }
    : { handle: me.handle, name: `${name(me)} (in ${name(author)}'s corner)`, respect: me.respect, skills: mark.setup[`${side}_skills`], isYou: true, avatar_style: me.avatar_style };
  const rival: ArenaFighter = {
    handle: opponent?.handle ?? "?", name: name(opponent), respect: opponent?.respect ?? 0, skills: mark.setup[`${other}_skills`], isYou: false,
    avatar_style: opponent?.avatar_style, tag: opponent?.is_house ? "House" : mark.setup.mode === "ghost" ? "Ghost" : undefined,
  };
  const arena = {
    fightId: `mark-${mark.id}`,
    status: reveal ? "finished" : "active",
    turn: mark.board.turn,
    toMove: mark.board.toMove,
    a: side === "a" ? solver : rival,
    b: side === "b" ? solver : rival,
    board: mark.board,
    before: null,
    steps: [] as ArenaStep[],
    result: null,
  };
  const graded = reveal ? gradePlan(mark.board, mark.played, edges) : null;
  const played = reveal ? stepsOf(mark.board, mark.played, edges) : null;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center gap-3">
        <FighterAvatar handle={author?.handle ?? "?"} face={author?.avatar_style} size={48} />
        <div className="min-w-0 flex-1">
          <p className="game text-2xl leading-tight">&ldquo;{CAPTIONS[mark.caption]}&rdquo;</p>
          <p className="text-sm font-medium text-muted">
            <Link href={`/fighters/${author?.handle}`} className="font-bold text-ink hover:text-p2">{name(author)}</Link>, turn {mark.turn} against {name(opponent)} ·{" "}
            {timeAgo(mark.created_at)}
          </p>
        </div>
        <div className="flex gap-2">
          {mark.carved_at ? <span className="chip bg-volt">Carved</span> : isFaded(mark) ? <span className="chip">Faded</span> : null}
          <Link href="/stairwell" className="btn-quiet px-3 py-1.5 text-sm">The wall</Link>
        </div>
      </header>

      {reveal ? (
        <Arena {...arena} before={mark.board} steps={played?.steps ?? []} board={played?.after ?? mark.board}>
          <div className="space-y-2 px-4 py-3 text-sm font-medium">
            <p>
              <span className="font-bold">{name(author)} played:</span> {acts(mark.played)}
              {graded ? <span className="chip ml-2 text-xs">{GRADE_LABEL[graded.grade]}</span> : null}
            </p>
            {mine ? (
              <p>
                <span className="font-bold">You answered:</span> {acts(mine.plan)} <span className="chip ml-1 bg-ink text-xs text-paper">{GRADE_LABEL[mine.grade]}</span>
              </p>
            ) : null}
            {graded ? (
              <p>
                <span className="font-bold">The engine&apos;s line:</span> {acts(graded.best)}
              </p>
            ) : null}
          </div>
        </Arena>
      ) : (
        <>
          <p className="rounded-xl border-[3px] border-ink bg-volt-soft px-3 py-2 font-bold">
            You&apos;re in {name(author)}&apos;s corner, turn {mark.turn}. What do you play? You get one answer.
          </p>
          <FightStage
            arena={arena}
            planner={{
              fightId: arena.fightId,
              board: mark.board,
              side,
              edgesMe: edges[side],
              edgesThem: edges[other],
              me: solver,
              them: rival,
              discovered: [],
              submit: answerMarkMove,
              traps: false,
            }}
          />
        </>
      )}

      <section aria-labelledby="answers">
        <h2 id="answers" className="panel">Answers <span className="rounded-md bg-line px-1.5 text-sm">{answers.length}</span></h2>
        {answers.length ? (
          <ul className="space-y-2">
            {answers.map((a) => {
              const p = people.get(a.fighter_id);
              return (
                <li key={a.fighter_id} className="card-game flex flex-wrap items-center gap-3 p-3">
                  <FighterAvatar handle={p?.handle ?? "?"} face={p?.avatar_style} size={28} />
                  <span className="min-w-0 flex-1 font-bold">{name(p)}</span>
                  {reveal ? <span className="text-sm font-medium">{acts(a.plan)}</span> : null}
                  <span className={`chip text-xs ${a.grade === "best" ? "bg-volt" : ""}`}>{GRADE_LABEL[a.grade]}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="card-game p-4 font-medium text-muted">Nobody has answered yet.</p>
        )}
        {!reveal ? <p className="mt-2 text-xs font-medium text-muted">Their moves stay hidden until you answer.</p> : null}
      </section>
    </div>
  );
}
