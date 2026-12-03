import { ActionForm, SubmitButton } from "@/components/action-form";
import { blockAction, regularAction, reportAction, unblockAction } from "@/app/actions/safety";
import { REPORT_KINDS } from "@/lib/game/safety";

/** On someone else's profile: keep them on your list, block them, or report them. */
export function ProfileActions({ userId, displayName, regular, blocked }: { userId: string; displayName: string; regular: boolean; blocked: boolean }) {
  return (
    <section className="card-game space-y-3 p-4" aria-label={`More about ${displayName}`}>
      {!blocked ? (
        <ActionForm action={regularAction}>
          <input type="hidden" name="user_id" value={userId} />
          <input type="hidden" name="on" value={regular ? "0" : "1"} />
          <SubmitButton variant="quiet" className="w-full" pending="…">
            {regular ? "★ On your regulars (remove)" : "☆ Add to your regulars"}
          </SubmitButton>
        </ActionForm>
      ) : null}

      <ActionForm action={blocked ? unblockAction : blockAction}>
        <input type="hidden" name="user_id" value={userId} />
        <SubmitButton variant="quiet" className="w-full" pending="…">
          {blocked ? `Unblock ${displayName}` : `Block ${displayName}`}
        </SubmitButton>
      </ActionForm>

      <details className="group">
        <summary className="cursor-pointer text-sm font-bold text-muted underline underline-offset-4">Report {displayName}</summary>
        <ActionForm action={reportAction} className="mt-3 space-y-2">
          <input type="hidden" name="user_id" value={userId} />
          <label htmlFor="report-kind" className="label">What&apos;s wrong?</label>
          <select id="report-kind" name="kind" required className="field" defaultValue="">
            <option value="" disabled>Pick one</option>
            {Object.entries(REPORT_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <label htmlFor="report-detail" className="label">Anything we should know (optional)</label>
          <textarea id="report-detail" name="detail" maxLength={500} rows={3} className="field resize-none" />
          <SubmitButton className="w-full" pending="Sending…">Send report</SubmitButton>
          <p className="text-xs font-medium text-muted">They won&apos;t know who reported them.</p>
        </ActionForm>
      </details>
    </section>
  );
}
