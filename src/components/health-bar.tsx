import { RULES } from "@/lib/game/engine";
import { Bolt } from "@/components/game-ui";

/**
 * Fighting-game health bar, measured out of the base health (RULES.baseHp).
 * Volt yellow is health left, red is damage taken this fight,
 * purple hatching is max health lost to bruises from earlier fights.
 * P1 drains toward the centre from the left, P2 mirrors it.
 */
export function HealthBar({
  hp,
  maxHp,
  side = "p1",
  label,
}: {
  hp: number;
  maxHp: number;
  side?: "p1" | "p2";
  label: string;
}) {
  const base = RULES.baseHp;
  const pct = (n: number) => `${(Math.max(0, n) / base) * 100}%`;
  const low = hp / maxHp <= 0.3;
  const mirror = side === "p2";
  return (
    <div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={maxHp}
        aria-valuenow={hp}
        className={`relative h-7 overflow-hidden rounded-md border-[3px] border-ink bg-ink ${mirror ? "skew-x-[14deg]" : "-skew-x-[14deg]"}`}
        style={{ boxShadow: "3px 3px 0 #000" }}
      >
        <div className={`flex h-full ${mirror ? "flex-row-reverse" : ""}`}>
          <div
            className="h-full transition-[width] duration-700"
            style={{
              width: pct(hp),
              background: low
                ? "linear-gradient(180deg,#ff7a85,#e8202f)"
                : "linear-gradient(180deg,#fff27a,#ffd21f 55%,#f5b800)",
            }}
          />
          <div className="h-full bg-blood transition-[width] duration-700" style={{ width: pct(maxHp - hp) }} />
          <div className="hatch h-full" style={{ width: pct(base - maxHp) }} title="Lost to bruises from earlier fights" />
        </div>
        {/* segment ticks every 10 health */}
        <div className="pointer-events-none absolute inset-0 flex">
          {Array.from({ length: RULES.maxStamina }, (_, i) => (
            <span key={i} className="h-full flex-1 border-r-2 border-ink/25 last:border-r-0" />
          ))}
        </div>
      </div>
      <div className={`mt-1.5 flex items-baseline gap-1.5 ${mirror ? "flex-row-reverse" : ""}`}>
        <span className="game text-2xl leading-none tabular-nums">{hp}</span>
        <span className="text-xs font-bold text-muted">/ {maxHp} HP</span>
      </div>
    </div>
  );
}

/** Stamina as ten pips of 10. */
export function StaminaBar({ stamina, side = "p1" }: { stamina: number; side?: "p1" | "p2" }) {
  const full = Math.round(stamina);
  const mirror = side === "p2";
  return (
    <div
      className={`flex items-center gap-2 ${mirror ? "flex-row-reverse" : ""}`}
      role="meter"
      aria-label="Stamina"
      aria-valuemin={0}
      aria-valuemax={RULES.maxStamina}
      aria-valuenow={stamina}
    >
      <Bolt size={11} />
      <div className={`flex gap-[2px] sm:gap-[3px] ${mirror ? "flex-row-reverse" : ""}`}>
        {Array.from({ length: RULES.maxStamina }, (_, i) => (
          <span
            key={i}
            className={`h-2 w-1.5 -skew-x-[20deg] rounded-[2px] border-[1.5px] border-ink sm:h-2.5 sm:w-3 ${i < full ? "bg-stamina" : "bg-card"}`}
          />
        ))}
      </div>
      <span className="text-xs font-bold tabular-nums text-muted">{stamina}</span>
    </div>
  );
}

/** "Next heals in 3h 20m · all healed in 19h". */
export function HealingTimer({ nextMs, allMs }: { nextMs: number; allMs: number }) {
  const fmt = (ms: number) => {
    const m = Math.ceil(ms / 60_000);
    return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`;
  };
  return (
    <p className="mt-1 text-xs font-semibold text-muted">
      Next bruise heals in {fmt(nextMs)}
      {allMs > nextMs ? ` · all healed in ${fmt(allMs)}` : ""}
    </p>
  );
}

export function BruiseMeter({ bruises }: { bruises: number }) {
  return (
    <span className="inline-flex items-center gap-[3px]" title={`${bruises} of ${RULES.maxBruises} bruises`}>
      {Array.from({ length: RULES.maxBruises }, (_, i) => (
        <span
          key={i}
          className={`inline-block size-3 rotate-45 rounded-[3px] border-[1.5px] border-ink ${i < bruises ? "bg-bruise" : "bg-card"}`}
        />
      ))}
    </span>
  );
}
