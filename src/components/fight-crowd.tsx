"use client";

import { useState } from "react";
import { reactToFight } from "@/app/actions/social";
import { useLive } from "@/lib/live";
import { useT } from "@/lib/i18n/client";
import { sfx } from "@/lib/audio/sound";

const FACES: Record<string, string> = { fire: "🔥", wow: "😱", clap: "👏", laugh: "😂", skull: "💀" };
const ORDER = ["fire", "wow", "clap", "laugh", "skull"] as const;

type Float = { id: number; r: string; x: number };

/** The crowd under the ring: tap to react, and everyone's reactions float up live. */
export function FightCrowd({ fightId, totals, open }: { fightId: string; totals: Record<string, number>; open: boolean }) {
  const t = useT();
  const [counts, setCounts] = useState(totals);
  const [floats, setFloats] = useState<Float[]>([]);
  const [note, setNote] = useState<string | null>(null);

  const pop = (r: string) => {
    const id = Math.random();
    setFloats((f) => [...f.slice(-14), { id, r, x: 8 + Math.random() * 84 }]);
    window.setTimeout(() => setFloats((f) => f.filter((x) => x.id !== id)), 2200);
  };

  useLive({
    name: `crowd:${fightId}`,
    enabled: open,
    listen: (ch) =>
      ch.on("postgres_changes", { event: "INSERT", schema: "public", table: "fight_reactions", filter: `fight_id=eq.${fightId}` }, (p) => {
        const r = (p.new as { reaction?: string }).reaction;
        if (!r || !(r in FACES)) return;
        setCounts((c) => ({ ...c, [r]: (c[r] ?? 0) + 1 }));
        pop(r);
      }),
    onChange: () => {},
  });

  const send = async (r: string) => {
    sfx("tap");
    setNote(null);
    const res = await reactToFight(fightId, r);
    if (!res.ok) setNote(res.error ?? null);
  };

  const total = ORDER.reduce((n, r) => n + (counts[r] ?? 0), 0);
  if (!open && !total) return null;
  return (
    <div className="card-game relative flex flex-wrap items-center gap-2 overflow-visible px-3 py-2">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-full h-40 overflow-hidden">
        {floats.map((f) => (
          <span key={f.id} className="a-crowd absolute bottom-0 text-2xl" style={{ left: `${f.x}%` }}>
            {FACES[f.r]}
          </span>
        ))}
      </div>
      <span className="game text-sm">{t("crowd.label")}</span>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("crowd.react")}>
        {ORDER.map((r) => (
          <button
            key={r}
            type="button"
            disabled={!open}
            onClick={() => send(r)}
            aria-label={`${r} (${counts[r] ?? 0})`}
            className="flex items-center gap-1 rounded-lg border-2 border-ink bg-card px-2 py-0.5 text-sm font-bold hover:bg-volt-soft active:translate-y-px disabled:opacity-70"
          >
            <span aria-hidden>{FACES[r]}</span>
            <span className="tabular-nums text-xs">{counts[r] ?? 0}</span>
          </button>
        ))}
      </div>
      {note ? <span className="text-xs font-bold text-blood">{note}</span> : null}
    </div>
  );
}
