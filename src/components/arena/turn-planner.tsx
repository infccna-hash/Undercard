"use client";

import { useActionState, useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { lockIn } from "@/app/actions/fights";
import { sfx } from "@/lib/audio/sound";
import { Bolt, MOVE_COLOR, MoveIcon } from "@/components/game-ui";
import { Ring, type ArenaFighter } from "@/components/arena/arena";
import {
  ACTIONS,
  ACTION_INFO,
  NAMED_COMBOS,
  actionsThisTurn,
  applyAction,
  beginTurn,
  costOf,
  fillNarration,
  legalPlans,
  playTurn,
  whyNot,
  type Action,
  type Board,
  type Edge,
  type NamedCombo,
  type Side,
  type Step,
  type Why,
} from "@/lib/game/engine";

const WHY: Record<Why, string> = {
  reach: "out of reach",
  stamina: "not enough stamina",
  blocked_square: "already next to them",
  ropes: "on the ropes",
  tied: "tied up",
  pinned: "they're on the ropes",
  turn_over: "turn's full",
  no_heavy_twice: "one heavy a turn",
};

/**
 * Plan your turn. Every action shows exactly what it would do from where you
 * stand, because nothing is hidden and nothing is random. Pick one or two,
 * see the ring after them and the most they can hit you back for, then commit.
 */
export function TurnPlanner({
  fightId,
  board,
  side,
  edgesMe,
  edgesThem,
  me,
  them,
  discovered,
}: {
  fightId: string;
  board: Board;
  side: Side;
  edgesMe: Edge[];
  edgesThem: Edge[];
  me: ArenaFighter;
  them: ArenaFighter;
  discovered: string[];
}) {
  const [plan, setPlan] = useState<Action[]>([]);
  const [state, action] = useActionState(lockIn, null);
  const max = actionsThisTurn(board);
  const other: Side = side === "a" ? "b" : "a";

  // Walk the plan so far: each step's exact result, and the board after it.
  const { steps, cur } = useMemo(() => {
    let b = beginTurn(board, edgesMe);
    const out: Step[] = [];
    for (let i = 0; i < plan.length; i++) {
      const s = applyAction(b, plan[i], edgesMe, edgesThem, plan.slice(0, i));
      out.push(s);
      b = s.after;
    }
    return { steps: out, cur: b };
  }, [board, plan, edgesMe, edgesThem]);

  const done = plan.length >= max || plan.some((p) => ACTION_INFO[p].endsTurn) || cur[other].hp <= 0;

  // The most they could hit you for on their next turn, from where your plan leaves you.
  const threat = useMemo(() => {
    if (!plan.length || cur[other].hp <= 0) return null;
    const after = playTurn(board, plan, edgesMe, edgesThem).after;
    let best = { dmg: 0, plan: [] as Action[] };
    for (const p of legalPlans(after, edgesThem, edgesMe)) {
      const t = playTurn(after, p, edgesThem, edgesMe);
      const dmg = t.steps.reduce((s, x) => s + x.damage, 0);
      if (dmg > best.dmg) best = { dmg, plan: p };
    }
    return best;
  }, [board, plan, edgesMe, edgesThem, cur, other]);

  const add = (a: Action) => {
    sfx("tap");
    setPlan((p) => [...p, a]);
  };

  const names = (t: string) => fillNarration(t, side === "a" ? me.name : them.name, side === "a" ? them.name : me.name);
  const dist = Math.abs(cur.a.pos - cur.b.pos);
  const ghost = plan.length ? cur : null;

  return (
    <form action={action} className="card-game-lg overflow-hidden" aria-labelledby="plan-heading">
      <input type="hidden" name="fight_id" value={fightId} />
      {plan.map((p, i) => <input key={i} type="hidden" name="beat" value={p} />)}

      <div className="flex flex-wrap items-center justify-between gap-2 border-b-[3px] border-ink bg-ink px-4 py-2.5">
        <h2 id="plan-heading" className="game text-lg text-paper">Your move</h2>
        <span className="flex items-center gap-2 text-sm font-bold text-paper">
          <Bolt size={11} /> {cur[side].stamina} stamina
          <span className="text-paper/60">·</span>
          {dist} {dist === 1 ? "square" : "squares"} apart
          <span className="text-paper/60">·</span>
          {max === 1 ? "1 action (you opened)" : `${plan.length}/${max} actions`}
        </span>
      </div>

      <div className="border-b-[3px] border-dashed border-ink/20 px-3 pt-3 sm:px-5">
        <Ring board={beginTurn(board, edgesMe)} a={side === "a" ? me : them} b={side === "a" ? them : me} ghost={ghost} />
        <p className="py-2 text-center text-xs font-bold text-muted">{plan.length ? "Faded: where you'll both be after this turn." : "Pick an action below. You'll see exactly what it does before you commit."}</p>
      </div>

      {/* actions */}
      <div className="grid grid-cols-3 gap-2 p-3 sm:grid-cols-5 sm:p-4 lg:grid-cols-9">
        {ACTIONS.map((a) => {
          const why = done ? "turn_over" : whyNot(cur, a, edgesMe, plan);
          const preview = !why ? applyAction(cur, a, edgesMe, edgesThem, plan) : null;
          const cost = costOf(a, edgesMe);
          return (
            <button
              key={a}
              type="button"
              disabled={!!why}
              onClick={() => add(a)}
              title={ACTION_INFO[a].blurb}
              aria-label={`${ACTION_INFO[a].label}: costs ${cost}. ${preview ? effectText(preview) : `Can't: ${WHY[why!]}`}. ${ACTION_INFO[a].blurb}`}
              className="flex flex-col items-center rounded-xl border-[3px] border-ink px-1 pb-1.5 pt-2 text-center transition-transform enabled:hover:-translate-y-0.5 disabled:opacity-40"
              style={{ background: MOVE_COLOR[a], boxShadow: why ? "none" : "3px 3px 0 #000" }}
            >
              <MoveIcon move={a} size={30} />
              <span className="game mt-1 text-xs leading-none" style={{ color: a === "heavy" || a === "grapple" || a === "strike" ? "#fff" : "#000", WebkitTextStroke: a === "heavy" || a === "grapple" || a === "strike" ? "0.6px #000" : undefined }}>
                {ACTION_INFO[a].label}
              </span>
              <span className="mt-1 rounded bg-card/90 px-1 text-[0.65rem] font-bold leading-4 text-ink">
                {cost}⚡ {preview ? shortEffect(preview) : WHY[why!]}
              </span>
            </button>
          );
        })}
      </div>

      {/* what the plan does */}
      <div className="space-y-2 border-t-[3px] border-dashed border-ink/20 px-3 py-3 sm:px-5">
        {steps.length ? (
          <ol className="space-y-1.5">
            {steps.map((s, i) => (
              <li key={i} className="flex items-start gap-2 text-sm font-semibold">
                <span className="game mt-0.5 flex size-5 shrink-0 items-center justify-center rounded border-2 border-ink bg-volt text-[0.65rem]">{i + 1}</span>
                <span>
                  {names(s.narration)} <span className="text-muted">{effectText(s)}</span>
                  {comboNote(s, discovered)}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm font-medium text-muted">Nothing planned yet.</p>
        )}
        {threat ? (
          <p className={`rounded-lg border-2 border-ink px-3 py-1.5 text-sm font-bold ${threat.dmg >= 20 ? "bg-p2-soft" : "bg-paper"}`}>
            {threat.dmg
              ? `From there, the most ${them.name} can hit you for next turn is ${threat.dmg} (${threat.plan.map((x) => ACTION_INFO[x].label.toLowerCase()).join(" + ")}).`
              : `From there, ${them.name} can't hit you next turn.`}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t-[3px] border-ink px-3 py-3 sm:px-4">
        <CommitButton ready={plan.length > 0} full={done} />
        {plan.length ? (
          <button type="button" onClick={() => setPlan((p) => p.slice(0, -1))} className="text-sm font-bold text-muted underline underline-offset-4">
            Undo
          </button>
        ) : null}
        {state?.error ? <p role="alert" className="text-sm font-bold text-blood">{state.error}</p> : null}
      </div>
    </form>
  );
}

function shortEffect(s: Step): string {
  if (s.damage) return `${s.damage} dmg`;
  const has = (k: string) => s.tags.some((t) => t.kind === k);
  if (s.action === "feint") return has("guard_broken") ? "breaks guard" : "no effect";
  if (s.action === "shove") return has("guard_broken") ? "push + break" : "push back";
  if (s.action === "grapple") return "ties up";
  if (s.action === "block") return "cover up";
  if (s.action === "rest") return "+3⚡";
  if (s.action === "advance") return "closer";
  if (s.action === "retreat") return "away";
  return s.tags.some((t) => t.kind === "guarded") ? "0 dmg" : "";
}

function effectText(s: Step): string {
  const has = (k: string) => s.tags.some((t) => t.kind === k);
  const bits: string[] = [];
  if (s.damage || ["strike", "heavy", "grapple"].includes(s.action)) bits.push(`${s.damage} damage`);
  if (has("guarded")) bits.push("into the guard");
  if (has("ropes")) bits.push("+4 on the ropes");
  if (has("open")) bits.push("+6, they were open");
  if (has("flow")) bits.push("second hit bonus");
  if (has("counter")) bits.push("counter");
  if (has("finisher")) bits.push("finisher");
  if (has("counter_ready")) bits.push("gives them a counter");
  if (s.action === "heavy") bits.push("leaves you open");
  if (has("tied")) bits.push("they can't step back next turn");
  if (has("drained")) bits.push("they lose 2 stamina");
  return bits.length ? `(${bits.join(", ")})` : "";
}

function comboNote(s: Step, discovered: string[]) {
  const c = s.tags.find((t) => t.kind === "combo");
  if (!c || c.kind !== "combo") return null;
  return discovered.includes(c.combo) ? (
    <span className="ml-1 rounded border-2 border-ink bg-bruise px-1 text-xs text-white">{NAMED_COMBOS[c.combo as NamedCombo].label}</span>
  ) : (
    <span className="ml-1 text-xs font-bold text-bruise">+6: something about that sequence. Land it to find out.</span>
  );
}

function CommitButton({ ready, full }: { ready: boolean; full: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn flex-1 py-3 text-lg sm:min-w-60 sm:flex-none" disabled={!ready || pending}>
      {pending ? "Moving…" : !ready ? "Pick an action" : full ? "Make your move" : "End turn here"}
    </button>
  );
}
