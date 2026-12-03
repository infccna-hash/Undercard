import { MoveToken } from "@/components/game-ui";
import { ACTIONS, ACTION_INFO, RING, RULES } from "@/lib/game/engine";
import { getT } from "@/lib/i18n/server";
import type { Key } from "@/lib/i18n/dict";

/** The whole rulebook on one card. Every number here is the real one from the ring. */
export async function RingGuide({ compact = false }: { compact?: boolean }) {
  const t = await getT();
  return (
    <div className="card-game overflow-hidden">
      <ul className="divide-y-2 divide-ink/5">
        {ACTIONS.map((a) => {
          const info = ACTION_INFO[a];
          return (
            <li key={a} className="flex items-start gap-2.5 px-3 py-2">
              <MoveToken move={a} size={compact ? 26 : 32} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="game text-sm">{t(`act.${a}` as Key)}</span>
                  <span className="text-xs font-bold text-muted">
                    {info.cost}⚡{info.reach ? ` · reach ${info.reach}` : ""}
                    {info.damage ? ` · ${info.damage} dmg` : ""}
                    {info.guarded !== null && info.damage ? ` (${info.guarded} into a guard)` : ""}
                  </span>
                </p>
                {!compact ? <p className="text-sm font-medium leading-snug">{t(`blurb.${a}` as Key)}</p> : null}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="space-y-1 border-t-[3px] border-ink bg-paper px-3 py-2.5 text-xs font-semibold leading-relaxed sm:text-sm">
        <p>Turns alternate. Two actions a turn; whoever opens gets one on their first. You get {RING.regen} stamina back at the start of each turn.</p>
        <p>
          On the ropes: hits land +{RING.ropesBonus}. Open (just threw a heavy): the next hit lands +{RING.openBonus}. Second hit in one turn: +{RING.flowBonus}.
          A counter (soak a heavy with your guard) makes your next hit land {Math.round(RING.counterShare * 100)}% harder.
        </p>
        <p>After {RULES.maxTurns} turns, the judges go on health left. Nothing is hidden and nothing is random: the better plan wins.</p>
      </div>
    </div>
  );
}
