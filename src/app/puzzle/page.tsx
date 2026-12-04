import type { Metadata } from "next";
import Link from "next/link";
import { requireFighter } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";
import type { Key } from "@/lib/i18n/dict";
import { getPuzzle, solveRow, streakOf } from "@/lib/game/daily-puzzle";
import { normalizeFighter, playTurn, type Action, type Board, type Side } from "@/lib/game/engine";
import { FightStage } from "@/components/arena/turn-planner";
import { Arena } from "@/components/arena/arena";
import type { ArenaStep } from "@/lib/game/steps";
import { puzzleMove } from "@/app/actions/puzzle";
import { name } from "@/lib/format";

export const metadata: Metadata = { title: "Daily puzzle" };

const fix = (b: Board): Board => ({ ...b, a: normalizeFighter(b.a), b: normalizeFighter(b.b) });

/** Steps of a turn, shaped for the ring's replay. */
function stepsOf(b: Board, plan: Action[], turn: number): { steps: ArenaStep[]; after: Board } {
  const t = playTurn(b, plan);
  return {
    after: t.after,
    steps: t.steps.map((s, i) => ({ round: turn * 10 + i, turn, beat: i + 1, actor: s.side, action: s.action, damage: s.damage, tags: s.tags.map((x) => ({ ...x, side: s.side })), narration: s.narration, board: s.after })),
  };
}

export default async function PuzzlePage() {
  const { profile: me } = await requireFighter();
  const t = await getT();
  const [puzzle, row, streak] = await Promise.all([getPuzzle(), solveRow(me.id), streakOf(me.id)]);

  if (!puzzle) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <h1 className="display-pop text-5xl">{t("puzzle.title")}</h1>
        <p className="font-semibold">{t("puzzle.none")}</p>
      </div>
    );
  }

  const side: Side = puzzle.side;
  const start = fix(puzzle.board);
  // Puzzles are played without traps.
  const noTraps = (b: Board): Board => ({ ...b, a: { ...b.a, trap: false, trapUsed: true }, b: { ...b.b, trap: false, trapUsed: true } });

  let board = noTraps(start);
  let before: Board | null = null;
  let steps: ArenaStep[] = [];
  if (row?.solved_at && row.progress?.from) {
    const ko = stepsOf(noTraps(fix(row.progress.from)), row.progress.first, row.progress.from.turn);
    before = noTraps(fix(row.progress.from));
    steps = ko.steps;
    board = noTraps(fix(row.progress.board));
  } else if (row?.progress) {
    const first = stepsOf(board, row.progress.first, start.turn);
    const reply = stepsOf(first.after, row.progress.reply, start.turn + 1);
    before = board;
    steps = [...first.steps, ...reply.steps];
    board = noTraps(fix(row.progress.board));
  }
  const solved = !!row?.solved_at;
  const meF = { handle: me.handle, name: name(me), respect: me.respect, skills: [], isYou: true, avatar_style: me.avatar_style };
  const themF = { handle: "the_puzzle", name: t("puzzle.title"), respect: 0, skills: [], isYou: false, avatar_style: 3, tag: "House" as const };
  const arena = {
    fightId: `puzzle-${puzzle.seed}`,
    status: solved ? "finished" : "active",
    turn: board.turn,
    toMove: board.toMove,
    a: side === "a" ? meF : themF,
    b: side === "b" ? meF : themF,
    board,
    before,
    steps,
    result: solved ? { winner: side, reason: "knockout" } : null,
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="display-pop text-5xl">{t("puzzle.title")}</h1>
          <p className="max-w-prose font-semibold">{t("puzzle.intro", { side: t(side === "a" ? "puzzle.left" : "puzzle.right") })}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <span className="chip bg-volt">{t("puzzle.streak", { n: streak })}</span>
          {row?.attempts ? <span className="chip">{t("puzzle.tries", { n: row.attempts })}</span> : null}
        </div>
      </div>

      {row?.progress && !solved ? (
        <p role="status" className="rounded-xl border-[3px] border-ink bg-volt-soft px-3 py-2 font-bold">
          {t("puzzle.reply", { p: row.progress.reply.map((a) => t(`act.${a}` as Key)).join(" + ") })}
        </p>
      ) : null}

      {solved ? (
        <Arena {...arena}>
          <div className="space-y-2 px-4 py-3">
            <p className="game text-xl">{t("puzzle.solved")}</p>
            <p className="text-sm font-semibold">{t("puzzle.solvedIn", { n: row!.attempts })}</p>
            <Link href="/dashboard" className="btn inline-block">{t("nav.fights")}</Link>
          </div>
        </Arena>
      ) : (
        <FightStage
          key={`${board.turn}-${row?.attempts ?? 0}`}
          arena={arena}
          planner={{
            fightId: arena.fightId,
            board,
            side,
            edgesMe: [],
            edgesThem: [],
            me: meF,
            them: themF,
            discovered: [],
            submit: puzzleMove,
            traps: false,
          }}
        />
      )}
    </div>
  );
}
