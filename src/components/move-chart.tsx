import { BEATS, MOVES, MOVE_INFO } from "@/lib/game/engine";
import { Bolt, MoveToken } from "@/components/game-ui";

/** Who beats whom, as a compact reference card. Used on the landing page and in fights. */
export function MoveChart({ compact = false }: { compact?: boolean }) {
  return (
    <div className="card-game overflow-hidden">
      <table className={`w-full border-collapse text-left ${compact ? "text-sm" : "text-base"}`}>
        <caption className="border-b-[3px] border-ink bg-volt px-3 py-2 text-left text-sm font-bold">
          Every move beats two and loses to two
        </caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Move</th>
            <th scope="col">Beats</th>
            <th scope="col">Stamina cost</th>
            <th scope="col">Damage</th>
          </tr>
        </thead>
        <tbody>
          {MOVES.map((m) => (
            <tr key={m} className="border-b-2 border-ink/10 last:border-b-0">
              <th scope="row" className="py-2 pl-3 pr-2">
                <span className="flex items-center gap-2">
                  <MoveToken move={m} size={compact ? 30 : 36} />
                  <span className="game text-sm">{MOVE_INFO[m].label}</span>
                </span>
              </th>
              <td className="py-2 pr-2">
                <span className="flex items-center gap-1" aria-label={BEATS[m].map((b) => MOVE_INFO[b].label).join(" and ")}>
                  <span className="text-xs font-bold text-muted">beats</span>
                  {BEATS[m].map((b) => (
                    <MoveToken key={b} move={b} size={compact ? 22 : 26} />
                  ))}
                </span>
              </td>
              <td className="py-2 pr-1 text-right">
                <span className="inline-flex items-center gap-0.5 text-xs font-bold tabular-nums">
                  <Bolt size={8} />
                  {MOVE_INFO[m].cost}
                </span>
              </td>
              <td className="py-2 pr-3 text-right">
                <span className="game text-sm tabular-nums text-p2">{MOVE_INFO[m].damage}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
