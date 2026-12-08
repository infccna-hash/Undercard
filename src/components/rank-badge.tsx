"use client";

import { tierFor } from "@/components/game-ui";
import { useT } from "@/lib/i18n/client";
import type { Key } from "@/lib/i18n/dict";

/** A tier's name in the viewer's language: "Brawler", "Bagarreur", "مشاغب". */
const tierKey = (name: string) => `tier.${name.toLowerCase()}` as Key;

export function RankBadge({ respect, size = "md" }: { respect: number; size?: "sm" | "md" }) {
  const t = useT();
  const { tier } = tierFor(respect);
  return (
    <span
      className={`game inline-flex items-center gap-1.5 rounded-lg border-[2.5px] border-ink ${
        size === "sm" ? "px-1.5 py-0 text-[0.65rem]" : "px-2.5 py-0.5 text-xs"
      }`}
      style={{ background: tier.color, color: tier.text, boxShadow: "2px 2px 0 #000" }}
    >
      <svg viewBox="0 0 12 12" width={size === "sm" ? 9 : 11} height={size === "sm" ? 9 : 11} aria-hidden>
        <path d="M6 0.8 L7.6 4.2 L11.2 4.6 L8.5 7 L9.3 10.6 L6 8.8 L2.7 10.6 L3.5 7 L0.8 4.6 L4.4 4.2 Z" fill="currentColor" />
      </svg>
      {t(tierKey(tier.name))}
    </span>
  );
}

export function RankProgress({ respect }: { respect: number }) {
  const t = useT();
  const { next, progress } = tierFor(respect);
  if (!next) return <p className="text-sm font-bold">{t("tier.top")}</p>;
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs font-bold">
        <span>{t("tier.next", { name: t(tierKey(next.name)) })}</span>
        <span className="tabular-nums text-muted">{t("tier.toGo", { n: next.min - respect })}</span>
      </div>
      <div className="mt-1 h-3.5 overflow-hidden rounded-full border-[2.5px] border-ink bg-card">
        <div className="h-full" style={{ width: `${progress * 100}%`, background: next.color }} />
      </div>
    </div>
  );
}
