"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { lockIn } from "@/app/actions/fights";
import { sfx } from "@/lib/audio/sound";
import { Bolt, MOVE_COLOR, MoveIcon } from "@/components/game-ui";
import {
  BEATS,
  MOVES,
  MOVE_INFO,
  NAMED_COMBOS,
  RULES,
  WEEKLY_RULES,
  counterShare,
  edgesFor,
  isRuleKey,
  moveCost,
  moveDamage,
  namedComboFor,
  staminaRegen,
  type Move,
  type NamedCombo,
} from "@/lib/game/engine";

/**
 * The tray: tap moves to fill three slots, tap a slot to clear it, then throw.
 * Shows stamina beat by beat so you can see a beat that will stumble, flags a
 * counter you're carrying, and names a combo only if you've discovered it.
 */
export function ComboBuilder({
  fightId,
  turn,
  stamina,
  skills = [],
  counterReady,
  discovered,
  rule,
}: {
  fightId: string;
  turn: number;
  stamina: number;
  skills?: string[];
  counterReady: boolean;
  discovered: string[];
  rule?: string | null;
}) {
  const sk = edgesFor(skills, rule);
  const twist = isRuleKey(rule) && rule !== "standard" ? WEEKLY_RULES[rule] : null;
  const [slots, setSlots] = useState<(Move | null)[]>([null, null, null]);
  const [state, action] = useActionState(lockIn, null);

  const add = (m: Move) => {
    sfx("tap");
    setSlots((s) => {
      const i = s.indexOf(null);
      if (i === -1) return s;
      const next = [...s];
      next[i] = m;
      return next;
    });
  };
  const clear = (i: number) => setSlots((s) => s.map((x, j) => (j === i ? null : x)));

  // Stamina projection: what's left before each beat.
  let st = stamina;
  const before: number[] = [];
  const stumbles: boolean[] = [];
  for (const m of slots) {
    before.push(st);
    if (!m) { stumbles.push(false); continue; }
    const cost = moveCost(m, sk);
    stumbles.push(st < cost);
    st = Math.min(RULES.maxStamina, st - (st < cost ? 0 : cost) + staminaRegen(sk));
  }
  const full = slots.every(Boolean);
  const named = full ? namedComboFor(slots as Move[]) : null;
  const knownName = named && discovered.includes(named) ? NAMED_COMBOS[named as NamedCombo].label : null;
  const canOpen = slots[0] ? stamina >= moveCost(slots[0], sk) : false;
  const nextFree = slots.indexOf(null);

  return (
    <form action={action} onSubmit={() => sfx("lock")} className="card-game-lg overflow-hidden" aria-labelledby="combo-heading">
      <input type="hidden" name="fight_id" value={fightId} />
      {slots.map((m, i) => (m ? <input key={i} type="hidden" name="beat" value={m} /> : null))}

      <div className="flex flex-wrap items-center justify-between gap-2 border-b-[3px] border-ink bg-volt px-4 py-2">
        <h2 id="combo-heading" className="game text-base leading-none sm:text-lg">Turn {turn}: build your combo</h2>
        <p className="text-xs font-bold">Hidden until they throw theirs</p>
      </div>

      {twist ? (
        <p className="border-b-[3px] border-ink bg-bruise-soft px-4 py-1.5 text-sm font-bold">
          <span className="game mr-2 rounded bg-bruise px-1.5 py-0.5 text-xs text-white">{twist.label}</span>
          {twist.blurb}
        </p>
      ) : null}

      {counterReady ? (
        <p className="border-b-[3px] border-ink bg-p1 px-4 py-1.5 text-sm font-bold text-white">
          Counter chance! If your first move lands, it hits {Math.round(counterShare(sk) * 100)}% harder.
        </p>
      ) : null}

      {/* slots */}
      <div className="grid grid-cols-3 gap-2 px-3 pt-3 sm:gap-3 sm:px-4">
        {slots.map((m, i) => (
          <button
            key={i}
            type="button"
            onClick={() => clear(i)}
            aria-label={m ? `Beat ${i + 1}: ${MOVE_INFO[m].label}. Tap to remove.` : `Beat ${i + 1}: empty`}
            className={`relative flex h-14 items-center justify-center gap-2 rounded-xl border-[3px] sm:h-[4.5rem] ${
              m ? "border-ink" : i === nextFree ? "border-dashed border-p2 bg-p2-soft" : "border-dashed border-ink/30 bg-paper"
            }`}
            style={m ? { background: MOVE_COLOR[m], boxShadow: "3px 3px 0 #000" } : undefined}
          >
            <span className="game absolute left-1.5 top-0.5 text-[0.6rem] opacity-70">{i + 1}</span>
            {m ? (
              <>
                <span className="rounded-full border-2 border-ink bg-card p-1"><MoveIcon move={m} size={26} /></span>
                <span className="game hidden text-sm sm:inline" style={{ color: m === "feint" ? "#000" : "#fff" }}>{MOVE_INFO[m].label}</span>
              </>
            ) : (
              <span className="text-xs font-bold text-muted">{i === nextFree ? "Pick a move" : "Empty"}</span>
            )}
            {m && stumbles[i] ? (
              <span className="game absolute -bottom-2 left-1/2 -translate-x-1/2 -rotate-3 whitespace-nowrap rounded border-2 border-ink bg-card px-1 text-[0.6rem] text-blood">
                Stumbles
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {/* stamina line */}
      <div className="flex items-center justify-between gap-2 px-3 pt-2 text-[0.7rem] font-bold text-muted sm:px-4">
        <span className="flex items-center gap-1"><Bolt size={9} /> {stamina} now</span>
        {knownName ? <span className="game rounded-md border-2 border-ink bg-bruise px-1.5 text-[0.65rem] text-white">{knownName}</span> : null}
        {full ? <span>{st} left after the turn</span> : <span>Tap a slot to clear it</span>}
      </div>

      {/* move pad */}
      <div className="grid grid-cols-5 gap-1.5 px-3 pb-3 pt-2 sm:gap-2 sm:px-4">
        {MOVES.map((m) => {
          const cost = moveCost(m, sk);
          const dmg = moveDamage(m, sk);
          return (
            <button
              key={m}
              type="button"
              onClick={() => add(m)}
              disabled={nextFree === -1}
              className="group flex flex-col items-center rounded-xl border-[3px] border-ink bg-card px-0.5 pb-1 pt-1.5 transition-transform active:translate-y-0.5 disabled:opacity-50"
              style={{ boxShadow: "3px 3px 0 #000" }}
              aria-label={`${MOVE_INFO[m].label}: costs ${cost}, deals ${dmg}, beats ${BEATS[m].join(" and ")}`}
            >
              <span className="flex size-9 items-center justify-center rounded-lg border-2 border-ink sm:size-10" style={{ background: MOVE_COLOR[m] }}>
                <MoveIcon move={m} size={24} />
              </span>
              <span className="game mt-1 text-[0.6rem] leading-none sm:text-xs">{MOVE_INFO[m].label}</span>
              <span className="mt-0.5 text-[0.6rem] font-bold leading-none text-muted tabular-nums">
                {cost}<span aria-hidden>⚡</span> {dmg > MOVE_INFO[m].damage ? <span className="text-bruise">{dmg}</span> : dmg}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t-[3px] border-dashed border-ink/30 px-3 py-3 sm:px-4">
        <ThrowButton ready={full && canOpen} />
        <button type="button" onClick={() => setSlots([null, null, null])} className="text-sm font-bold text-muted underline underline-offset-4">
          Clear
        </button>
        {full && !canOpen ? <p className="text-xs font-bold text-blood">Not enough stamina to open with that.</p> : null}
        {state?.error ? <p role="alert" className="text-sm font-bold text-blood">{state.error}</p> : null}
      </div>
      <p className="sr-only">Stamina before each beat: {before.join(", ")}.</p>
    </form>
  );
}

function ThrowButton({ ready }: { ready: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn flex-1 py-3 text-lg sm:flex-none sm:min-w-60" disabled={!ready || pending}>
      {pending ? "Throwing…" : ready ? "Throw combo" : "Fill all three"}
    </button>
  );
}
