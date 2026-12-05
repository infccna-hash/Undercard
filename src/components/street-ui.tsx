import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar } from "@/components/game-ui";
import { offer } from "@/app/actions/street";
import { SKILL_INFO, type Skill } from "@/lib/game/engine";
import { name, timeAgo } from "@/lib/format";
import type { Profile } from "@/lib/types";

/* ------------------------------------------------------------------ */
/* Intel                                                               */
/* ------------------------------------------------------------------ */

export function QualityPips({ quality, samples }: { quality: "rough" | "solid" | "sharp"; samples: number }) {
  const n = quality === "sharp" ? 3 : quality === "solid" ? 2 : 1;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold" title={`${samples} moves observed`}>
      <span className="flex gap-0.5">
        {[1, 2, 3].map((i) => (
          <span key={i} className={`h-2.5 w-2 -skew-x-12 rounded-sm border-[1.5px] border-ink ${i <= n ? "bg-p1" : "bg-card"}`} />
        ))}
      </span>
      <span className="capitalize">{quality}</span>
    </span>
  );
}

export function VerifiedStamp() {
  return (
    <span
      className="game inline-flex -rotate-6 items-center gap-1 rounded-md border-2 border-win px-1.5 py-0 text-[0.65rem] text-win"
      title="Built by the game from real rounds. It can't be faked."
    >
      ✓ Verified
    </span>
  );
}

export function Tells({ tells }: { tells: string[] }) {
  if (!tells.length) return <p className="text-sm font-medium text-muted">Nothing stands out yet.</p>;
  return (
    <ul className="space-y-1.5 text-sm font-medium">
      {tells.map((t) => (
        <li key={t} className="flex gap-2">
          <span aria-hidden className="game text-p2">!</span>
          {t}
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Rumours                                                             */
/* ------------------------------------------------------------------ */

export function VerdictChip({ verdict, createdAt }: { verdict: string | null; createdAt: string }) {
  if (verdict === "true") return <span className="chip bg-win text-white">Checked out</span>;
  if (verdict === "bluff") return <span className="chip bg-p2 text-white">Bluff</span>;
  if (verdict === "unknown") return <span className="chip">Couldn&apos;t confirm</span>;
  const due = new Date(new Date(createdAt).getTime() + 72 * 3_600_000);
  const hours = Math.max(1, Math.round((due.getTime() - Date.now()) / 3_600_000));
  return <span className="chip bg-volt-soft">Unconfirmed, checked in {hours} h</span>;
}

export function TipsterRecord({ record }: { record?: { true: number; bluff: number } }) {
  const n = (record?.true ?? 0) + (record?.bluff ?? 0);
  if (!n) return <span className="text-xs font-bold text-muted">No track record</span>;
  return (
    <span className="text-xs font-bold text-muted">
      Tips: <span className="text-win">{record!.true} true</span>,{" "}
      <span className="text-blood">{record!.bluff} {record!.bluff === 1 ? "bluff" : "bluffs"}</span>
    </span>
  );
}

export function RumourRow({
  text,
  author,
  verdict,
  createdAt,
  record,
  isMine,
  audience,
}: {
  text: string;
  author?: Profile;
  verdict: string | null;
  createdAt: string;
  record?: { true: number; bluff: number };
  isMine: boolean;
  audience: string;
}) {
  return (
    <li className="card-game flex gap-3 p-3">
      {author ? <FighterAvatar handle={author.handle} face={author.avatar_style} size={40} /> : null}
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-muted">
          {isMine ? "You told" : `${name(author)} told`} {audience}, {timeAgo(createdAt)}
        </p>
        <p className="mt-0.5 text-lg font-bold leading-snug">&ldquo;{text}&rdquo;</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <VerdictChip verdict={verdict} createdAt={createdAt} />
          {!isMine ? <TipsterRecord record={record} /> : null}
        </div>
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Skills                                                              */
/* ------------------------------------------------------------------ */

/**
 * One place that turns a loadout key into words. Today a slot only holds skills;
 * when gear can be equipped, add its labels here and every screen follows.
 * An unknown key falls back to itself rather than breaking the page.
 */
const SLOT_INFO: Record<string, { label: string; blurb: string } | undefined> = SKILL_INFO;
export const labelFor = (k: string) => SLOT_INFO[k]?.label ?? k;
export const blurbFor = (k: string) => SLOT_INFO[k]?.blurb ?? "";

/**
 * Scouting on the challenge screen: what the challenger would bring if you
 * accepted right now. Shown only to the fighter being called out, never on a
 * public list, so it's a read on one opponent and not a catalogue.
 */
export function LoadoutIntel({ who, keys }: { who: string; keys: readonly string[] }) {
  return (
    <div className="mt-4 rounded-xl border-2 border-dashed border-ink/40 bg-bruise-soft/50 p-3">
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Intel</p>
      {keys.length ? (
        <>
          <p className="mt-1 text-sm font-bold">If you accept now, {who} brings:</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {keys.map((k) => (
              <li key={k} title={blurbFor(k)} className="rounded-md border-2 border-ink bg-card px-2 py-0.5 text-sm font-bold">
                {labelFor(k)}
                {blurbFor(k) ? <span className="block text-xs font-medium text-muted">{blurbFor(k)}</span> : null}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs font-medium text-muted">It locks in when the fight starts. Until you accept, they can still change it.</p>
        </>
      ) : (
        <p className="mt-1 text-sm font-bold">{who} is bringing nothing extra: no skills.</p>
      )}
    </div>
  );
}

export function SkillChip({ skill, muted = false }: { skill: Skill; muted?: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border-2 border-ink px-1.5 text-[0.7rem] font-bold ${muted ? "bg-paper text-muted" : "bg-bruise-soft"}`}
      title={SKILL_INFO[skill].blurb}
    >
      <svg viewBox="0 0 10 10" width={8} height={8} aria-hidden>
        <path d="M5 0.5 L9.5 5 L5 9.5 L0.5 5 Z" fill="#7a3ff2" stroke="#000" strokeWidth="1" />
      </svg>
      {SKILL_INFO[skill].label}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Deals                                                               */
/* ------------------------------------------------------------------ */

export interface Option { value: string; label: string }

/**
 * Give something, optionally ask for something back. Leaving "want" on
 * "Nothing" makes it a gift, which goes through at once.
 */
export function OfferForm({
  give,
  giveOptions,
  wantOptions,
  to,
  submitLabel = "Make the offer",
  compact = false,
}: {
  give?: Option; // fixed thing to give
  giveOptions?: Option[];
  wantOptions: Option[];
  to?: string; // fixed recipient handle
  submitLabel?: string;
  compact?: boolean;
}) {
  return (
    <ActionForm action={offer} className={compact ? "space-y-2" : "space-y-3"}>
      {give ? <input type="hidden" name="give" value={give.value} /> : null}
      {giveOptions ? (
        <label className="block">
          <span className="label">Give</span>
          <select name="give" required className="field">
            {giveOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      ) : null}
      {to ? (
        <input type="hidden" name="to" value={to} />
      ) : (
        <label className="block">
          <span className="label">To</span>
          <input name="to" required placeholder="@handle" autoCapitalize="off" className="field" />
        </label>
      )}
      <label className="block">
        <span className="label">Ask for</span>
        <select name="want" className="field" defaultValue="none">
          <option value="none">Nothing (it&apos;s a gift)</option>
          {wantOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      {!compact ? (
        <label className="block">
          <span className="label">Note (optional)</span>
          <input name="note" maxLength={140} placeholder="Owe you one" className="field" />
        </label>
      ) : null}
      <SubmitButton pending="Sending…" className="w-full">{submitLabel}</SubmitButton>
    </ActionForm>
  );
}
