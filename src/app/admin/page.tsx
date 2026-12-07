import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireFighter } from "@/lib/auth";
import { profilesById } from "@/lib/queries";
import { name, timeAgo } from "@/lib/format";
import { FighterAvatar } from "@/components/game-ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { closeReportAction } from "@/app/actions/moderation";
import { isModerator, openCountsBySubject, recentActions, reportsFor } from "@/lib/game/moderation";
import { REPORT_KINDS, type ReportKind } from "@/lib/game/safety";
import { hiddenMessages } from "@/lib/game/locker";
import { messageAction } from "@/app/actions/locker";
import { hiddenOnWall } from "@/lib/game/wall";
import { restoreWallForm } from "@/app/actions/wall";

export const metadata: Metadata = { title: "Moderation" };

/**
 * Moderators only (profiles.moderator, set by hand). Everyone else gets a 404,
 * so the page doesn't announce itself. Reporters are never shown.
 */
export default async function Admin({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { supabase, profile: me } = await requireFighter();
  if (!isModerator(me)) notFound();
  const { show } = await searchParams;
  const status = show === "reviewed" || show === "dismissed" ? show : "open";
  const [reports, actions, hidden, wallHidden] = await Promise.all([reportsFor(me, status), recentActions(me), hiddenMessages(me), hiddenOnWall(me)]);
  const counts = await openCountsBySubject(me, reports.map((r) => r.subject_id));
  const people = await profilesById(supabase, [...reports.map((r) => r.subject_id), ...actions.map((a) => a.moderator_id), ...hidden.map((m) => m.author_id), ...wallHidden.map((w) => w.author_id)]);

  return (
    <div className="space-y-10">
      <header>
        <h1 className="display-pop text-5xl">Moderation</h1>
        <p className="mt-2 font-medium text-muted">Reports never show who sent them. Every action here is logged with your name.</p>
        <nav className="mt-4 flex gap-2 text-sm font-bold" aria-label="Report status">
          {(["open", "reviewed", "dismissed"] as const).map((s) => (
            <Link key={s} href={s === "open" ? "/admin" : `/admin?show=${s}`} className={`chip capitalize ${status === s ? "bg-volt" : ""}`}>{s}</Link>
          ))}
        </nav>
      </header>

      <section aria-labelledby="reports">
        <h2 id="reports" className="panel">Reports <span className="rounded-md bg-line px-1.5 text-sm">{reports.length}</span></h2>
        {reports.length ? (
          <ul className="space-y-3">
            {reports.map((r) => {
              const p = people.get(r.subject_id);
              const n = counts.get(r.subject_id) ?? 0;
              return (
                <li key={r.id} className="card-game space-y-2 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <FighterAvatar handle={p?.handle ?? "?"} face={p?.avatar_style} size={30} />
                    <Link href={`/fighters/${p?.handle}`} className="font-bold hover:text-p2">{name(p)}</Link>
                    <span className="chip text-xs">{REPORT_KINDS[r.kind as ReportKind] ?? r.kind}</span>
                    {n > 1 ? <span className="chip bg-p2 text-xs text-white">{n} open reports</span> : null}
                    <span className="ml-auto text-xs font-bold text-muted">{timeAgo(r.created_at)}</span>
                  </div>
                  {r.detail ? <p className="rounded-lg border-2 border-ink/20 bg-paper px-3 py-2 text-sm font-medium">{r.detail}</p> : null}
                  {p?.vow && r.kind === "vow" ? <p className="text-sm font-medium">Their vow: &ldquo;{p.vow}&rdquo;</p> : null}
                  {r.status === "open" ? (
                    <ActionForm action={closeReportAction} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="report_id" value={r.id} />
                      <input name="note" maxLength={500} placeholder="Note for the log (optional)" className="field min-w-0 flex-1 py-1.5 text-sm" />
                      <SubmitButton name="outcome" value="reviewed" pending="…" className="py-1.5 text-sm">Reviewed</SubmitButton>
                      <SubmitButton name="outcome" value="dismissed" variant="quiet" pending="…" className="py-1.5 text-sm">Dismiss</SubmitButton>
                    </ActionForm>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="card-game p-4 font-medium text-muted">Nothing here.</p>
        )}
      </section>

      <section aria-labelledby="hidden">
        <h2 id="hidden" className="panel">Hidden messages <span className="rounded-md bg-line px-1.5 text-sm">{hidden.length}</span></h2>
        {hidden.length ? (
          <ul className="space-y-2">
            {hidden.map((m) => (
              <li key={m.id} className="card-game flex flex-wrap items-start gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">
                    {name(people.get(m.author_id))} <span className="text-xs text-muted">· {timeAgo(m.created_at)} · hidden {m.hidden_by ? "by a leader or moderator" : "by reports"}</span>
                  </p>
                  <p className="whitespace-pre-wrap break-words font-medium">{m.body}</p>
                </div>
                <ActionForm action={messageAction}>
                  <input type="hidden" name="message_id" value={m.id} />
                  <input type="hidden" name="what" value="restore" />
                  <SubmitButton variant="quiet" pending="…" className="py-1.5 text-sm">Restore</SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        ) : (
          <p className="card-game p-4 font-medium text-muted">Nothing hidden.</p>
        )}
      </section>

      <section aria-labelledby="wall-hidden">
        <h2 id="wall-hidden" className="panel">Hidden on the wall <span className="rounded-md bg-line px-1.5 text-sm">{wallHidden.length}</span></h2>
        {wallHidden.length ? (
          <ul className="space-y-2">
            {wallHidden.map((w) => (
              <li key={`${w.kind}-${w.id}`} className="card-game flex flex-wrap items-start gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">
                    {name(people.get(w.author_id))} <span className="text-xs text-muted">· {w.kind} · {timeAgo(w.created_at)} · hidden {w.hidden_by ? "by a moderator" : "by reports"}</span>
                  </p>
                  <p className="whitespace-pre-wrap break-words font-medium">{w.body}</p>
                </div>
                <ActionForm action={restoreWallForm}>
                  <input type="hidden" name="kind" value={w.kind} />
                  <input type="hidden" name="id" value={w.id} />
                  <SubmitButton variant="quiet" pending="…" className="py-1.5 text-sm">Restore</SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        ) : (
          <p className="card-game p-4 font-medium text-muted">Nothing hidden.</p>
        )}
      </section>

      <section aria-labelledby="log">
        <h2 id="log" className="panel">Log</h2>
        {actions.length ? (
          <ul className="space-y-1 text-sm font-medium">
            {actions.map((a) => (
              <li key={a.id} className="card-game flex flex-wrap gap-2 px-3 py-2">
                <span className="font-bold">{name(people.get(a.moderator_id))}</span>
                <span>{a.action.replace("_", " ")}</span>
                <span className="text-muted">{a.target_kind} {a.target_id.slice(0, 8)}</span>
                {a.note ? <span className="text-muted">“{a.note}”</span> : null}
                <span className="ml-auto text-xs text-muted">{timeAgo(a.created_at)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="card-game p-4 font-medium text-muted">No actions yet.</p>
        )}
      </section>
    </div>
  );
}
