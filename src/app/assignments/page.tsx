import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { completeAssignment } from "@/app/actions/assignments";
import { requireFighter } from "@/lib/auth";
import { name, timeAgo } from "@/lib/format";
import { profilesById } from "@/lib/queries";
import { currentWeekStart } from "@/lib/week";
import type { Assignment } from "@/lib/types";

export const metadata: Metadata = { title: "Assignment" };

export default async function Assignments() {
  const { supabase, profile: me } = await requireFighter();
  const week = currentWeekStart();
  const [{ data: current }, { data: past }] = await Promise.all([
    supabase.from("assignments").select("*").eq("week_start", week).maybeSingle<Assignment>(),
    supabase.from("assignments").select("*").lt("week_start", week).order("week_start", { ascending: false }).limit(6),
  ]);

  const { data: completions } = current
    ? await supabase
        .from("assignment_completions")
        .select("user_id, note, completed_at")
        .eq("assignment_id", current.id)
        .order("completed_at", { ascending: false })
        .limit(50)
    : { data: [] as { user_id: string; note: string | null; completed_at: string }[] };
  const people = await profilesById(supabase, (completions ?? []).map((c) => c.user_id));
  const done = completions?.some((c) => c.user_id === me.id);

  return (
    <div className="max-w-3xl">
      <p className="text-muted">Week of {new Date(week + "T00:00:00Z").toLocaleDateString("en", { month: "long", day: "numeric", timeZone: "UTC" })}</p>
      {current ? (
        <>
          <h1 className="display-pop mt-2 text-5xl sm:text-6xl">{current.title}</h1>
          <p className="mt-4 text-xl leading-snug">{current.body}</p>
          <div className="mt-8 border-t-2 border-ink pt-4">
            {done ? (
              <p className="text-lg font-semibold text-win">You&apos;ve done this one. +{current.respect_reward} respect.</p>
            ) : (
              <ActionForm action={completeAssignment} className="space-y-3">
                <input type="hidden" name="assignment_id" value={current.id} />
                <label htmlFor="note" className="label">What happened? (optional, everyone can read it)</label>
                <textarea id="note" name="note" rows={3} maxLength={280} className="field" />
                <SubmitButton pending="Saving…">Mark as done for +{current.respect_reward} respect</SubmitButton>
              </ActionForm>
            )}
            <p className="mt-3 text-sm text-muted">It&apos;s on your honour. Nobody checks.</p>
          </div>

          <section aria-labelledby="who" className="mt-12">
            <h2 id="who" className="panel">Who&apos;s done it</h2>
            {completions?.length ? (
              <ul className="space-y-3">
                {completions.map((c) => {
                  const p = people.get(c.user_id);
                  return (
                    <li key={c.user_id} className="card-game px-4 py-3">
                      <Link href={`/fighters/${p?.handle}`} className="font-semibold hover:text-p2">{name(p)}</Link>
                      <span className="ml-2 text-sm text-muted">{timeAgo(c.completed_at)}</span>
                      {c.note ? <p className="mt-1">{c.note}</p> : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-3 text-muted">Nobody yet. Go first.</p>
            )}
          </section>
        </>
      ) : (
        <>
          <h1 className="display-pop mt-2 text-5xl sm:text-6xl">No assignment</h1>
          <p className="mt-4 text-muted">Nothing is posted for this week. Add rows to the assignments table to schedule more.</p>
        </>
      )}

      {past?.length ? (
        <section aria-labelledby="past" className="mt-12">
          <h2 id="past" className="panel">Earlier weeks</h2>
          <ul className="space-y-3">
            {(past as Assignment[]).map((a) => (
              <li key={a.id} className="card-game px-4 py-3">
                <span className="font-semibold">{a.title}</span>
                <span className="ml-2 text-sm text-muted">{a.body}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
