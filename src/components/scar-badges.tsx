import { SCARS_INFO, SCAR_ORDER } from "@/lib/scars-info";
import type { Scar, ScarKind } from "@/lib/types";

/** Claw-mark badge. Earned scars are inked in red; locked ones are pale outlines. */
function ScarMark({ earned }: { earned: boolean }) {
  return (
    <svg viewBox="0 0 32 32" width={30} height={30} aria-hidden>
      <rect x="2" y="2" width="28" height="28" rx="8" fill={earned ? "#ffe0e3" : "#fff"} stroke="#000" strokeWidth="2.5" />
      <g stroke={earned ? "#e8202f" : "#c9d3e3"} strokeWidth="3" strokeLinecap="round">
        <path d="M9 9 L18 23" />
        <path d="M14 7 L23 21" />
        <path d="M19 6 L26 17" />
      </g>
    </svg>
  );
}

export function ScarBadges({ scars, showLocked = true }: { scars: Scar[]; showLocked?: boolean }) {
  const earned = new Map(scars.map((s) => [s.kind, s]));
  const kinds: ScarKind[] = showLocked ? SCAR_ORDER : SCAR_ORDER.filter((k) => earned.has(k));
  if (!kinds.length) return <p className="text-sm font-medium text-muted">No scars yet. They come from fights that matter.</p>;
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {kinds.map((k) => {
        const got = earned.get(k);
        return (
          <li
            key={k}
            className={`flex items-center gap-3 rounded-xl border-[2.5px] px-3 py-2 ${got ? "border-ink bg-card" : "border-dashed border-ink/30 bg-paper"}`}
            style={got ? { boxShadow: "3px 3px 0 #000" } : undefined}
          >
            <ScarMark earned={Boolean(got)} />
            <span className="min-w-0">
              <span className={`game block text-sm ${got ? "" : "text-muted"}`}>{SCARS_INFO[k].title}</span>
              <span className="block text-xs font-medium text-muted">{SCARS_INFO[k].how}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
