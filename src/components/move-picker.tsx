"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { lockIn } from "@/app/actions/fights";
import { MOVES, MOVE_INFO, loadout, moveCost, moveDamage, type Move } from "@/lib/game/engine";
import { MoveCard } from "@/components/move-card";

const FAN = [
  { r: -7, y: 14 },
  { r: -3.5, y: 4 },
  { r: 0, y: 0 },
  { r: 3.5, y: 4 },
  { r: 7, y: 14 },
];

/** Your hand: five move cards fanned out. Pick one, then lock it in. */
export function MovePicker({
  fightId,
  stamina,
  round,
  skills = [],
}: {
  fightId: string;
  stamina: number;
  round: number;
  skills?: string[];
}) {
  const sk = loadout(skills);
  const [picked, setPicked] = useState<Move | null>(null);
  const [state, action] = useActionState(lockIn, null);

  return (
    <form action={action} aria-labelledby="pick-heading" className="card-game-lg overflow-hidden">
      <input type="hidden" name="fight_id" value={fightId} />
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-[3px] border-ink bg-volt px-5 py-3">
        <h2 id="pick-heading" className="game text-xl leading-none">
          Round {round}: pick your move
        </h2>
        <p className="text-sm font-bold">Hidden until they lock in too</p>
      </div>

      <fieldset className="grid grid-cols-2 gap-3 px-4 pb-6 pt-6 sm:grid-cols-5 sm:gap-2 sm:px-6 sm:pt-8">
        <legend className="sr-only">Move</legend>
        {MOVES.map((m, i) => {
          const cost = moveCost(m, sk);
          const affordable = stamina >= cost;
          const selected = picked === m;
          const fan = FAN[i];
          return (
            <label
              key={m}
              className="group relative block cursor-pointer transition-transform duration-150 has-[:disabled]:cursor-not-allowed has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-4 has-[:focus-visible]:outline-p1 sm:[transform:rotate(var(--r))_translateY(var(--y))] sm:hover:[transform:rotate(0deg)_translateY(-8px)]"
              style={
                {
                  "--r": selected ? "0deg" : `${fan.r}deg`,
                  "--y": selected ? "-18px" : `${fan.y}px`,
                  zIndex: selected ? 10 : undefined,
                } as React.CSSProperties
              }
            >
              <input
                type="radio"
                name="move"
                value={m}
                disabled={!affordable}
                checked={selected}
                onChange={() => setPicked(m)}
                className="sr-only"
              />
              <MoveCard move={m} selected={selected} disabled={!affordable} cost={cost} damage={moveDamage(m, sk)} />
              {!affordable ? (
                <span className="game absolute inset-x-2 top-1/2 -translate-y-1/2 -rotate-6 rounded-md border-2 border-ink bg-card py-1 text-center text-[0.7rem]">
                  Need {cost}
                </span>
              ) : null}
            </label>
          );
        })}
      </fieldset>

      <div className="flex flex-wrap items-center gap-4 border-t-[3px] border-dashed border-ink/30 px-5 py-4">
        <LockInButton picked={picked} />
        {picked ? <p className="text-sm font-medium text-muted">{MOVE_INFO[picked].blurb}</p> : null}
        {state?.error ? <p role="alert" className="text-sm font-bold text-blood">{state.error}</p> : null}
      </div>
    </form>
  );
}

function LockInButton({ picked }: { picked: Move | null }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn min-w-56 py-3.5 text-lg" disabled={!picked || pending}>
      {pending ? "Locking in…" : picked ? `Lock in ${MOVE_INFO[picked].label}` : "Pick a card"}
    </button>
  );
}
