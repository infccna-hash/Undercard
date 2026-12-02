import { BEATS, MOVE_INFO, type Move } from "@/lib/game/engine";
import { Bolt, MOVE_COLOR, MoveIcon } from "@/components/game-ui";

/** One move as a playing card. Purely visual; the picker wraps it in a radio. */
export function MoveCard({
  move,
  selected = false,
  disabled = false,
  compact = false,
  cost,
  damage,
}: {
  move: Move;
  selected?: boolean;
  disabled?: boolean;
  compact?: boolean;
  cost?: number; // after skills
  damage?: number; // after skills
}) {
  const info = { ...MOVE_INFO[move], cost: cost ?? MOVE_INFO[move].cost, damage: damage ?? MOVE_INFO[move].damage };
  const boosted = info.damage > MOVE_INFO[move].damage;
  const color = MOVE_COLOR[move];
  const darkText = move === "feint";
  return (
    <span
      className={`flex h-full flex-col overflow-hidden rounded-2xl border-[3px] border-ink bg-card transition-[transform,box-shadow] duration-150 ${
        disabled ? "grayscale" : ""
      }`}
      style={{
        boxShadow: selected ? "0 0 0 4px #ffd21f, 6px 8px 0 #000" : "4px 4px 0 #000",
      }}
    >
      <span
        className="game flex items-center justify-between px-2.5 py-1.5 text-[0.95rem] leading-none"
        style={{ background: color, color: darkText ? "#000" : "#fff" }}
      >
        {info.label}
        <span className="flex items-center gap-0.5" aria-label={`Costs ${info.cost} stamina`}>
          {Array.from({ length: Math.max(1, Math.round(info.cost / 5)) }, (_, i) => (
            <Bolt key={i} size={7} />
          ))}
        </span>
      </span>
      <span
        className={`relative flex flex-1 items-center justify-center border-y-[3px] border-ink ${compact ? "py-3" : "py-5"}`}
        style={{
          backgroundColor: `${color}22`,
          backgroundImage: `radial-gradient(circle at 1px 1px, ${color}55 1.2px, transparent 1.4px)`,
          backgroundSize: "9px 9px",
        }}
      >
        <span className="flex items-center justify-center rounded-full border-[3px] border-ink bg-card p-2" style={{ boxShadow: "2px 2px 0 #000" }}>
          <MoveIcon move={move} size={compact ? 34 : 44} />
        </span>
        <span
          className={`game absolute right-1.5 top-1.5 flex size-9 items-center justify-center text-sm ${boosted ? "text-bruise" : "text-ink"}`}
          aria-label={`Deals ${info.damage} damage`}
          style={{
            background: "#fff",
            clipPath: "polygon(50% 0,62% 30%,96% 18%,74% 46%,100% 66%,66% 70%,70% 100%,50% 78%,28% 100%,32% 70%,0 66%,26% 46%,4% 18%,38% 30%)",
          }}
        >
          {info.damage}
        </span>
      </span>
      <span className="flex items-center justify-between gap-1 px-2 py-1.5 text-[0.7rem] font-bold">
        <span>Beats</span>
        <span className="flex gap-1">
          {BEATS[move].map((b) => (
            <span
              key={b}
              title={MOVE_INFO[b].label}
              className="flex size-6 items-center justify-center rounded-md border-2 border-ink"
              style={{ background: MOVE_COLOR[b] }}
            >
              <MoveIcon move={b} size={16} />
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}
