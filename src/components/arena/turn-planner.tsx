"use client";

import { useActionState, useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { lockIn } from "@/app/actions/fights";
import { sfx } from "@/lib/audio/sound";
import { Bolt, MOVE_COLOR, MoveIcon } from "@/components/game-ui";
import { Arena, type ArenaFighter, type ArenaProps } from "@/components/arena/arena";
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
  reach: "too far",
  stamina: "no stamina",
  blocked_square: "too close",
  ropes: "on the ropes",
  tied: "tied up",
  pinned: "they're on the ropes",
  turn_over: "turn's full",
  no_heavy_twice: "one heavy a turn",
};

/**
 * The whole fight in one place: the ring on top, your turn right under it.
 * Your plan shows up in the ring as you build it (faded fighters: where you'll
 * both be), so you never scroll between planning and watching.
 */
export function FightStage({ arena, planner }: { arena: Omit<ArenaProps, "ghost" | "children">; planner: PlannerProps }) {
  const [plan, setPlan] = useState<Action[]>([]);
  const ghost = useMemo(() => {
    if (!plan.length) return null;
    let b = beginTurn(planner.board, planner.edgesMe);
    for (let i = 0; i < plan.length; i++) b = applyAction(b, plan[i], planner.edgesMe, planner.edgesThem, plan.slice(0, i)).after;
    return b;
  }, [plan, planner.board, planner.edgesMe, planner.edgesThem]);
  return (
    <Arena {...arena} ghost={ghost}>
      <TurnPlanner {...planner} plan={plan} setPlan={setPlan} />
    </Arena>
  );
}

interface PlannerProps {
  fightId: string;
  board: Board;
  side: Side;
  edgesMe: Edge[];
  edgesThem: Edge[];
  me: ArenaFighter;
  them: ArenaFighter;
  discovered: string[];
}

/**
 * Plan your turn. Every action shows exactly what it would do from where you
 * stand, because nothing is hidden and nothing is random. Pick one or two,
 * see the most they can hit you back for, then commit.
 */
function TurnPlanner({
  fightId,
  board,
  side,
  edgesMe,
  edgesThem,
  them,
  me,
  discovered,
  plan,
  setPlan,
}: PlannerProps & { plan: Action[]; setPlan: (f: (p: Action[]) => Action[]) => void }) {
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

  return (
    <form action={action} aria-labelledby="plan-heading">
      <input type="hidden" name="fight_id" value={fightId} />
      {plan.map((p, i) => <input key={i} type="hidden" name="beat" value={p} />)}

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-ink px-3 py-1.5 sm:px-4">
        <h2 id="plan-heading" className="game text-base text-volt">Your move</h2>
        <span className="flex flex-wrap items-center gap-x-2 text-xs font-bold text-paper sm:text-sm">
          <span className="flex items-center gap-1"><Bolt size={10} /> {cur[side].stamina} stamina</span>
          <span className="text-paper/50">·</span>
          <span>{dist} {dist === 1 ? "square" : "squares"} apart</span>
          <span className="text-paper/50">·</span>
          <span>{max === 1 ? "1 action (you opened)" : `${plan.length}/${max} actions`}</span>
        </span>
      </div>

      {/* actions */}
      <div className="grid grid-cols-5 gap-1.5 p-2 sm:gap-2 sm:p-3 lg:grid-cols-9">
        {ACTIONS.map((a) => {
          const why = done ? "turn_over" : whyNot(cur, a, edgesMe, plan);
          const preview = !why ? applyAction(cur, a, edgesMe, edgesThem, plan) : null;
          const cost = costOf(a, edgesMe);
          const dark = a === "heavy" || a === "grapple" || a === "strike";
          return (
            <button
              key={a}
              type="button"
              disabled={!!why}
              onClick={() => add(a)}
              title={ACTION_INFO[a].blurb}
              aria-label={`${ACTION_INFO[a].label}: costs ${cost}. ${preview ? effectText(preview) : `Can't: ${WHY[why!]}`}. ${ACTION_INFO[a].blurb}`}
              className="flex flex-col items-center rounded-xl border-[2.5px] border-ink px-0.5 pb-1 pt-1.5 text-center transition-transform enabled:hover:-translate-y-0.5 disabled:opacity-35"
              style={{ background: MOVE_COLOR[a], boxShadow: why ? "none" : "2px 2px 0 #000" }}
            >
              <MoveIcon move={a} size={24} />
              <span className="game mt-0.5 text-[0.62rem] leading-none sm:text-xs" style={{ color: dark ? "#fff" : "#000", WebkitTextStroke: dark ? "0.6px #000" : undefined }}>
                {ACTION_INFO[a].label}
              </span>
              <span className="mt-1 max-w-full truncate rounded bg-card/90 px-1 text-[0.58rem] font-bold leading-4 text-ink sm:text-[0.65rem]">
                {cost}⚡ {preview ? shortEffect(preview) : WHY[why!]}
              </span>
            </button>
          );
        })}
      </div>

      {/* what the plan does, and commit */}
      <div className="sticky bottom-0 z-10 flex flex-col gap-2 border-t-2 border-dashed border-ink/20 bg-card px-3 py-2 sm:static sm:flex-row sm:items-center sm:px-4">
        <div className="min-w-0 flex-1 space-y-1">
          {steps.length ? (
            <ol className="space-y-0.5">
              {steps.map((s, i) => (
                <li key={i} className="flex items-start gap-1.5 text-xs font-semibold sm:text-sm">
                  <span className="game mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border-2 border-ink bg-volt text-[0.6rem]">{i + 1}</span>
                  <span>
                    {names(s.narration)} <span className="text-muted">{effectText(s)}</span>
                    {comboNote(s, discovered)}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-xs font-medium text-muted sm:text-sm">Pick an action. Faded fighters in the ring show where you&apos;ll both end up.</p>
          )}
          {threat ? (
            <p className={`rounded-md border-2 border-ink px-2 py-0.5 text-xs font-bold sm:text-sm ${threat.dmg >= 20 ? "bg-p2-soft" : "bg-paper"}`}>
              {threat.dmg
                ? `Then the most ${them.name} can hit you for is ${threat.dmg} (${threat.plan.map((x) => ACTION_INFO[x].label.toLowerCase()).join(" + ")}).`
                : `Then ${them.name} can't hit you next turn.`}
            </p>
          ) : null}
          {state?.error ? <p role="alert" className="text-sm font-bold text-blood">{state.error}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {plan.length ? (
            <button type="button" onClick={() => setPlan((p) => p.slice(0, -1))} className="text-sm font-bold text-muted underline underline-offset-4">
              Undo
            </button>
          ) : null}
          <CommitButton ready={plan.length > 0} full={done} />
        </div>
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
    <button type="submit" className="btn flex-1 py-2.5 text-base sm:min-w-52 sm:flex-none" disabled={!ready || pending}>
      {pending ? "Moving…" : !ready ? "Pick an action" : full ? "Make your move" : "End turn here"}
    </button>
  );
}
