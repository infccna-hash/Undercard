import Link from "next/link";
import type { Metadata } from "next";
import { requireFighter } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";
import type { Key } from "@/lib/i18n/dict";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { leaveMark } from "@/app/actions/stairwell";
import { myTurns } from "@/lib/game/stairwell";
import { CAPTIONS } from "@/lib/game/stairwell-rules";
import { profilesById } from "@/lib/queries";
import { name } from "@/lib/format";

export const metadata: Metadata = { title: "Leave a mark" };

/** Pick one of your turns from a finished fight and a line to go with it. */
export default async function NewMark({ searchParams }: { searchParams: Promise<{ fight?: string }> }) {
  const { supabase, profile: me } = await requireFighter();
  const t = await getT();
  const { fight: fightId } = await searchParams;
  const mine = fightId ? await myTurns(me.id, fightId) : null;
  if (!mine || !mine.turns.length) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <h1 className="display-pop text-5xl">Leave a mark</h1>
        <p className="card-game p-4 font-medium">There&apos;s no turn of yours to mark in that fight.</p>
        <Link href="/stairwell" className="btn inline-block">Back to the Stairwell</Link>
      </div>
    );
  }
  const { data: taken } = await supabase.from("marks").select("turn").eq("fight_id", mine.fight.id);
  const takenTurns = new Set((taken ?? []).map((r) => r.turn as number));
  const people = await profilesById(supabase, [mine.fight.challenger_id, mine.fight.opponent_id]);
  const them = people.get(mine.side === "a" ? mine.fight.opponent_id : mine.fight.challenger_id);
  const hp = (s: "a" | "b", b: (typeof mine.turns)[number]["board"]) => `${b[s].hp}`;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <h1 className="display-pop text-5xl">Leave a mark</h1>
        <p className="mt-2 font-medium text-muted">
          Your fight against <span className="font-bold text-ink">{name(them)}</span>. Pick the turn. Everyone who opens it sees the board before you moved,
          and answers with what they&apos;d have played.
        </p>
      </header>
      <ActionForm action={leaveMark} className="space-y-6">
        <input type="hidden" name="fight_id" value={mine.fight.id} />
        <fieldset className="space-y-2">
          <legend className="label">The turn</legend>
          {mine.turns.map((s, i) => {
            const other = s.side === "a" ? "b" : "a";
            const off = takenTurns.has(s.turn);
            return (
              <label key={s.turn} className={`card-game flex cursor-pointer items-center gap-3 p-3 has-[:checked]:bg-volt-soft ${off ? "opacity-50" : ""}`}>
                <input type="radio" name="turn" value={s.turn} required disabled={off} defaultChecked={!off && i === mine.turns.length - 1} />
                <span className="game shrink-0 text-sm">Turn {s.turn}</span>
                <span className="min-w-0 flex-1 text-sm font-medium">
                  You played {s.played.map((a) => t(`act.${a}` as Key)).join(" + ")}
                  <span className="text-muted"> · you {hp(s.side, s.board)}, them {hp(other, s.board)} health</span>
                </span>
                {off ? <span className="text-xs font-bold text-muted">On the wall</span> : null}
              </label>
            );
          })}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="label">Your line</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.entries(CAPTIONS).map(([key, line], i) => (
              <label key={key} className="card-game flex cursor-pointer items-center gap-2 p-2.5 font-bold has-[:checked]:bg-volt-soft">
                <input type="radio" name="caption" value={key} required defaultChecked={i === 1} />
                {line}
              </label>
            ))}
          </div>
        </fieldset>
        <SubmitButton pending="Marking…">Put it on the wall</SubmitButton>
      </ActionForm>
    </div>
  );
}
