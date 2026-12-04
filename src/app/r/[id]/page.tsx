import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Arena } from "@/components/arena/arena";
import { stepsFromRows } from "@/lib/game/steps";
import { MoveToken } from "@/components/game-ui";
import { name } from "@/lib/format";
import { ACTION_INFO, newBoard, type Board } from "@/lib/game/engine";
import { boardOf } from "@/lib/game/fight-service";
import { loadReplay } from "./data";

export const dynamic = "force-dynamic";

function headline(r: NonNullable<Awaited<ReturnType<typeof loadReplay>>>) {
  const { fight, a, b, rounds } = r;
  const w = fight.winner_id === a.id ? a : fight.winner_id === b.id ? b : null;
  const l = w === a ? b : a;
  const turns = rounds.at(-1)?.turn ?? 1;
  if (!w) return `${name(a)} and ${name(b)} fought to a draw`;
  if (fight.end_reason === "knockout") return `${name(w)} knocked out ${name(l)} in turn ${turns}`;
  if (fight.end_reason === "decision") return `${name(w)} beat ${name(l)} on the judges' cards`;
  return `${name(w)} beat ${name(l)}`;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const r = await loadReplay((await params).id);
  if (!r) return { title: "Replay" };
  const title = headline(r);
  return {
    title,
    description: "Watch the replay on Undercard, the fight club you play with friends.",
    openGraph: { title, description: "Watch the replay. Then come down the stairs.", type: "website" },
    twitter: { card: "summary_large_image", title },
  };
}

export default async function Replay({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const { id } = await params;
  const r = await loadReplay(id);
  if (!r) notFound();
  const { fight, a, b, rounds } = r;
  const board = boardOf(fight);
  const steps = stepsFromRows(rounds, board);
  const lastTurn = steps.at(-1)?.turn ?? 0;
  const turnSteps = steps.filter((x) => x.turn >= lastTurn - 1);
  const before: Board | null = turnSteps.length ? (steps.filter((x) => x.turn < lastTurn - 1).at(-1)?.board ?? newBoard(fight.a_max_hp ?? 100, fight.b_max_hp ?? 100)) : null;
  const winner = fight.winner_id === a.id ? "a" : fight.winner_id === b.id ? "b" : null;
  const from = (await searchParams).from;
  const turns = new Map<number, typeof steps>();
  for (const x of steps) turns.set(x.turn, [...(turns.get(x.turn) ?? []), x]);

  return (
    <div className="space-y-6">
      <header>
        <p className="chip mb-3 bg-volt">Replay</p>
        <h1 className="display-pop text-[clamp(2rem,6vw,3.5rem)] leading-[1.05]">{headline(r)}</h1>
      </header>

      <Arena
        fightId={`replay:${fight.id}`}
        status="finished"
        turn={lastTurn}
        toMove={board.toMove}
        a={{ handle: a.handle, name: name(a), respect: a.respect, skills: fight.a_skills, isYou: false, avatar_style: a.avatar_style }}
        b={{ handle: b.handle, name: name(b), respect: b.respect, skills: fight.b_skills, isYou: false, avatar_style: b.avatar_style, tag: fight.mode === "house" ? "House" : fight.mode === "ghost" ? "Ghost" : undefined }}
        board={board}
        before={before}
        steps={turnSteps}
        result={{ winner, reason: fight.end_reason ?? "decision" }}
      />

      <section className="card-game-lg grid gap-5 p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-6" style={{ background: "#fff4c2" }}>
        <div>
          <h2 className="game text-2xl">Think you'd have read it?</h2>
          <p className="mt-2 max-w-xl font-medium">
            Undercard is a fight club you play with friends. Turns alternate, nothing is hidden and nothing is random: you
            see the whole ring and the better plan wins. Invite only, so ask whoever sent you this.
          </p>
        </div>
        <Link href={`/login?mode=signup${from ? `&ref=${encodeURIComponent(from)}` : ""}`} className="btn px-6 py-3 text-lg">Come down the stairs</Link>
      </section>

      <section aria-labelledby="turns">
        <h2 id="turns" className="panel">Every turn</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[...turns.entries()].map(([t, rs]) => (
            <div key={t} className="card-game overflow-hidden">
              <p className="game border-b-2 border-ink/10 bg-paper px-3 py-1 text-xs text-muted">Turn {t}</p>
              <ol className="divide-y-2 divide-ink/5">
                {rs.map((x) => (
                  <li key={x.round} className="flex items-center gap-2 px-3 py-1.5">
                    <span className={`size-2.5 shrink-0 rounded-full border-[1.5px] border-ink ${x.actor === "a" ? "bg-p1" : "bg-p2"}`} aria-hidden />
                    <MoveToken move={x.action} size={24} />
                    <span className="min-w-0 flex-1 truncate text-xs font-bold">{x.actor === "a" ? name(a) : name(b)}: {ACTION_INFO[x.action].label.toLowerCase()}{x.damage ? ` (−${x.damage})` : ""}</span>
                    <span className="ml-auto text-xs font-bold tabular-nums">{x.board.a.hp}–{x.board.b.hp}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
