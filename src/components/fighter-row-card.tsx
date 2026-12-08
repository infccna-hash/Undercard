import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar, RankBadge } from "@/components/game-ui";
import { challenge } from "@/app/actions/fights";
import { quickFight } from "@/app/actions/social";
import type { FighterHit } from "@/lib/game/finder";

/** One fighter in the directory: who they are, and a way to call them out. */
export function FighterRow({
  p,
  online,
  chapter,
  labels = { challenge: "Challenge", quick: "Blitz", around: "Around now", profileOf: "{name}'s profile" },
}: {
  p: FighterHit;
  online: boolean;
  chapter: { name: string; slug: string } | null;
  labels?: { challenge: string; quick: string; around: string; profileOf: string };
}) {
  return (
    <li className="card-game flex min-w-0 flex-wrap items-center gap-3 p-3">
      <Link href={`/fighters/${p.handle}`} className="relative shrink-0" aria-label={labels.profileOf.replace("{name}", () => p.display_name ?? p.handle)}>
        <FighterAvatar handle={p.handle} face={p.avatar_style} size={52} />
        {online ? <span title={labels.around} className="absolute -bottom-1 -right-1 size-3.5 rounded-full border-2 border-ink" style={{ background: "#12a150" }} /> : null}
      </Link>
      <div className="min-w-0 flex-1">
        <Link href={`/fighters/${p.handle}`} className="game block truncate text-base hover:text-p2">{p.display_name ?? p.handle}</Link>
        <p className="truncate text-xs font-semibold text-muted">
          @{p.handle} · {p.wins}–{p.losses}
          {chapter ? <> · <Link href={`/chapters/${chapter.slug}`} className="underline underline-offset-2">{chapter.name}</Link></> : null}
        </p>
        <div className="mt-1"><RankBadge respect={p.respect} size="sm" /></div>
      </div>
      <div className="flex w-full gap-2 lg:w-auto lg:shrink-0 lg:flex-col lg:gap-1.5">
        <ActionForm action={challenge} className="flex-1 lg:flex-none">
          <input type="hidden" name="handle" value={p.handle} />
          <SubmitButton className="w-full px-3 py-1.5 text-sm" pending="…">{labels.challenge}</SubmitButton>
        </ActionForm>
        {online ? (
          <ActionForm action={quickFight} className="flex-1 lg:flex-none">
            <input type="hidden" name="handle" value={p.handle} />
            <SubmitButton variant="quiet" className="w-full px-3 py-1.5 text-sm lg:py-1 lg:text-xs" pending="…">{labels.quick}</SubmitButton>
          </ActionForm>
        ) : null}
      </div>
    </li>
  );
}
