import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar } from "@/components/game-ui";
import { speakVow } from "@/app/actions/profile";
import { LORE, VOW_MAX, type LorePage } from "@/lib/cult";
import { name, timeAgo } from "@/lib/format";
import type { ChronicleEntry, Profile } from "@/lib/types";

/** Standing in the order. Earned by deeds, so it sits next to the respect badge, not instead of it. */
export function OrderBadge({ title, meaning, legend = false }: { title: string; meaning: string; legend?: boolean }) {
  return (
    <span
      title={meaning}
      className={`game inline-flex items-center gap-1.5 rounded-md border-[2.5px] border-ink px-2 py-0.5 text-xs ${legend ? "bg-volt" : "bg-ink text-paper"}`}
      style={{ boxShadow: "2px 2px 0 #000" }}
    >
      <span aria-hidden className={`inline-block size-2 rotate-45 ${legend ? "bg-ink" : "bg-blood"}`} />
      {title}
    </span>
  );
}

export function VowQuote({ vow, at }: { vow: string; at: string | null }) {
  return (
    <figure className="relative mt-6 max-w-xl -rotate-[0.6deg] rounded-xl border-[3px] border-ink bg-card px-5 py-4" style={{ boxShadow: "4px 4px 0 #000" }}>
      <span aria-hidden className="game absolute -top-3 left-4 rounded bg-blood px-2 py-0.5 text-[0.65rem] text-white">Vow</span>
      <blockquote className="text-lg font-semibold leading-snug">“{vow}”</blockquote>
      {at ? <figcaption className="mt-1 text-xs font-bold text-muted">Spoken {new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}</figcaption> : null}
    </figure>
  );
}

export function VowForm() {
  return (
    <section className="card-game mt-6 max-w-xl overflow-hidden" aria-labelledby="vow-heading">
      <div className="border-b-[3px] border-ink bg-ink px-4 py-2">
        <h2 id="vow-heading" className="game text-base text-paper">Speak your vow</h2>
      </div>
      <ActionForm action={speakVow} className="space-y-3 p-4">
        <p className="text-sm font-medium">
          One line, in your own words: what you fight for, or what you won&apos;t do. It goes on your profile, and if you
          ever become a legend, into the Chronicle. <strong>You can&apos;t change it later.</strong>
        </p>
        <label className="sr-only" htmlFor="vow">Your vow</label>
        <textarea id="vow" name="vow" required minLength={3} maxLength={VOW_MAX} rows={2} className="field resize-none" placeholder="I never walk away from a fight I started." />
        <label className="flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" name="confirm" value="yes" required className="size-4 accent-blood" />
          I mean it. Lock it in.
        </label>
        <SubmitButton pending="Speaking…">Speak it</SubmitButton>
      </ActionForm>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* The Unwritten                                                       */
/* ------------------------------------------------------------------ */

export function LorePageCard({ page, index, found, isNew = false }: { page: LorePage; index: number; found: boolean; isNew?: boolean }) {
  const lore = LORE[page];
  return (
    <article
      className={`relative flex overflow-hidden rounded-2xl border-[3px] border-ink ${found ? "bg-card" : "bg-paper"}`}
      style={{ boxShadow: found ? "5px 5px 0 #000" : "3px 3px 0 #000" }}
      aria-label={found ? lore.title : `Page ${index + 1}, not found yet`}
    >
      {/* spine */}
      <div className={`flex w-9 shrink-0 flex-col items-center justify-start border-r-[3px] border-ink pt-3 ${found ? "bg-ink" : "hatch"}`}>
        <span className={`game text-sm ${found ? "text-volt" : "rounded bg-card px-1 text-ink"}`}>{index + 1}</span>
      </div>
      <div className="min-w-0 flex-1 p-4">
        {found ? (
          <>
            <div className="flex items-start justify-between gap-2">
              <h3 className="game text-lg leading-tight">{lore.title}</h3>
              {isNew ? <span className="game shrink-0 -rotate-6 rounded border-2 border-ink bg-volt px-1.5 text-[0.65rem]">New</span> : null}
            </div>
            <div className="mt-2 space-y-2 text-[0.95rem] font-medium leading-relaxed">
              {lore.text.map((t, i) => <p key={i}>{withDoor(t)}</p>)}
            </div>
          </>
        ) : (
          <>
            <p className="game text-lg leading-tight text-muted" aria-hidden>? ? ?</p>
            <p className="mt-2 text-sm font-bold">{lore.hint}</p>
          </>
        )}
      </div>
    </article>
  );
}

/** The one page that mentions the door links to it. */
function withDoor(text: string) {
  const at = text.indexOf("/the-hour");
  if (at === -1) return text;
  return (
    <>
      {text.slice(0, at)}
      <Link href="/the-hour" className="font-bold underline decoration-blood decoration-2 underline-offset-4">/the-hour</Link>
      {text.slice(at + "/the-hour".length)}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* The Chronicle                                                       */
/* ------------------------------------------------------------------ */

const KIND_STYLE: Record<ChronicleEntry["kind"], { label: string; bg: string; fg: string }> = {
  legend: { label: "Legend", bg: "#ffd21f", fg: "#000" },
  keeper: { label: "The Hour", bg: "#000", fg: "#ffd21f" },
  hall: { label: "The Hall", bg: "#7a3ff2", fg: "#fff" },
  first_name: { label: "First", bg: "#7a3ff2", fg: "#fff" },
  named_finish: { label: "Finish", bg: "#ff3341", fg: "#fff" },
  comeback: { label: "Comeback", bg: "#12a150", fg: "#fff" },
  giant_slayer: { label: "Upset", bg: "#1a8cff", fg: "#fff" },
  card_champion: { label: "Champion", bg: "#ffd21f", fg: "#000" },
  house_cleaner: { label: "Basement", bg: "#c9d3e3", fg: "#000" },
  season: { label: "Season", bg: "#ffd21f", fg: "#000" },
  grudge: { label: "Grudge", bg: "#ff3341", fg: "#fff" },
  war: { label: "War", bg: "#000", fg: "#fff" },
  mentor: { label: "Vouched", bg: "#12a150", fg: "#fff" },
  closer: { label: "Closer", bg: "#ff3341", fg: "#fff" },
};

export function ChronicleList({ entries, people, now = Date.now() }: { entries: ChronicleEntry[]; people: Map<string, Profile>; now?: number }) {
  if (!entries.length) {
    return (
      <p className="card-game p-5 font-medium">
        Nothing has been written yet. Come-from-behind wins, upsets, finishes with a named combo, legends: when they happen, they
        go here, and they stay.
      </p>
    );
  }
  return (
    <ol className="relative space-y-4 border-l-[3px] border-dashed border-ink/40 pl-5 sm:pl-7">
      {entries.map((e) => {
        const k = KIND_STYLE[e.kind];
        const who = people.get(e.subject_id);
        return (
          <li key={e.id} className="relative">
            <span aria-hidden className="absolute -left-[1.85rem] top-4 size-3.5 rotate-45 border-2 border-ink sm:-left-[2.35rem]" style={{ background: k.bg }} />
            <div className="card-game flex items-start gap-3 p-3 sm:p-4">
              {who ? (
                <Link href={`/fighters/${who.handle}`} className="shrink-0" aria-label={name(who)}>
                  <FighterAvatar handle={who.handle} face={who.avatar_style} size={44} legend={!!who.legend_at} />
                </Link>
              ) : null}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="game rounded border-2 border-ink px-1.5 text-[0.65rem]" style={{ background: k.bg, color: k.fg }}>{k.label}</span>
                  <time dateTime={e.created_at} className="text-xs font-bold text-muted">{timeAgo(e.created_at, now)}</time>
                </div>
                <p className="mt-1 font-semibold leading-snug">{e.line}</p>
                {e.fight_id ? (
                  <Link href={`/fights/${e.fight_id}`} className="mt-1 inline-block text-xs font-bold text-muted underline underline-offset-4 hover:text-p2">
                    Watch the fight
                  </Link>
                ) : null}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Shown under a fight's result when it opened pages of the Unwritten. */
export function PagesFound({ pages }: { pages: LorePage[] }) {
  return (
    <section className="card-game overflow-hidden" aria-labelledby="pages-found">
      <div className="flex items-center gap-3 border-b-[3px] border-ink bg-ink px-4 py-2.5">
        <span aria-hidden className="game rounded bg-volt px-1.5 text-sm">{pages.length}</span>
        <h2 id="pages-found" className="game text-base text-paper">
          {pages.length === 1 ? "You found a page" : "You found pages"} of the Unwritten
        </h2>
      </div>
      <div className="flex flex-wrap items-center gap-2 p-4">
        {pages.map((p) => (
          <span key={p} className="chip bg-volt-soft text-sm">{LORE[p].title}</span>
        ))}
        <Link href="/lore?tab=unwritten" className="ml-auto text-sm font-bold underline decoration-2 underline-offset-4 hover:text-p2">
          Read {pages.length === 1 ? "it" : "them"}
        </Link>
      </div>
    </section>
  );
}

/** Dashboard card: your standing, your pages, the latest line of the Chronicle. */
export function LoreCard({
  pages,
  total,
  standing,
  vowed,
  latest,
  handle,
}: {
  pages: number;
  total: number;
  standing: { title: string; meaning: string };
  vowed: boolean;
  latest: ChronicleEntry | null;
  handle: string;
}) {
  return (
    <section aria-labelledby="lore-card" className="card-game overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b-[3px] border-ink bg-ink px-4 py-2.5">
        <h2 id="lore-card" className="game text-lg text-paper">The order</h2>
        <OrderBadge title={standing.title} meaning={standing.meaning} />
      </div>
      <div className="space-y-3 p-4">
        <Link href="/lore?tab=unwritten" className="flex items-center justify-between gap-2 rounded-xl border-2 border-ink bg-paper px-3 py-2 hover:bg-volt-soft">
          <span className="text-sm font-bold">Pages of the Unwritten</span>
          <span className="game tabular-nums">{pages} / {total}</span>
        </Link>
        {!vowed ? (
          <Link href={`/fighters/${handle}`} className="block rounded-xl border-2 border-dashed border-blood px-3 py-2 text-sm font-bold text-blood hover:bg-p2-soft">
            You haven&apos;t spoken your vow.
          </Link>
        ) : null}
        {latest ? (
          <div>
            <p className="text-xs font-bold text-muted">Latest in the Chronicle</p>
            <p className="mt-0.5 text-sm font-semibold leading-snug">{latest.line}</p>
          </div>
        ) : null}
        <Link href="/lore" className="inline-block text-sm font-bold underline decoration-2 underline-offset-4 hover:text-p2">Open the lore</Link>
      </div>
    </section>
  );
}
