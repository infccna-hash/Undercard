"use client";

import { useActionState, useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { lockIn } from "@/app/actions/fights";
import type { ActionState } from "@/lib/types";
import { sfx } from "@/lib/audio/sound";
import { Bolt, MOVE_COLOR, MoveIcon } from "@/components/game-ui";
import { Arena, type ArenaFighter, type ArenaProps } from "@/components/arena/arena";
import { MoveDial, type DialMove } from "@/components/arena/move-dial";
import {
  BASIC_ACTIONS,
  SIGNATURES,
  STYLES,
  STYLE_KEYS,
  TRAPPABLE,
  ACTION_INFO,
  NAMED_COMBOS,
  RING,
  actionsThisTurn,
  applyAction,
  beginTurn,
  costOf,
  fillNarration,
  legalPlans,
  playTurn,
  ropesBonusOf,
  whyNot,
  type Action,
  type Board,
  type Edge,
  type NamedCombo,
  type Side,
  type Step,
  type Why,
} from "@/lib/game/engine";
import { useT } from "@/lib/i18n/client";
import { localizeMessage } from "@/lib/i18n/messages";
import { narrateIn } from "@/lib/i18n/narrate";
import type { Key } from "@/lib/i18n/dict";
import { coachTip } from "@/lib/game/coach";
import { threatText } from "@/lib/game/explain-text";

type T = ReturnType<typeof useT>;
const whyKey = (w: Why) => `why.${w}` as Key;
/** Round the dial: moving in, the hits, the tricks, then the ways to end a turn. */
const DIAL_ORDER: Action[] = ["advance", "strike", "heavy", "grapple", "long_jab", "throw", "charge", "parry", "feint", "shove", "retreat", "block", "rest", "surge"];
const label = (t: T, a: Action) => t(`act.${a}` as Key);

/**
 * The whole fight in one place: the ring on top, your turn right under it.
 * Your plan shows up in the ring as you build it (faded fighters: where you'll
 * both be), so you never scroll between planning and watching.
 */
export function FightStage({ arena, planner, coach = false }: { arena: Omit<ArenaProps, "ghost" | "children">; planner: PlannerProps; coach?: boolean }) {
  const [plan, setPlan] = useState<Action[]>([]);
  const ghost = useMemo(() => {
    if (!plan.length) return null;
    let b = beginTurn(planner.board, planner.edgesMe);
    for (let i = 0; i < plan.length; i++) b = applyAction(b, plan[i], planner.edgesMe, planner.edgesThem, plan.slice(0, i)).after;
    return b;
  }, [plan, planner.board, planner.edgesMe, planner.edgesThem]);
  return (
    <Arena {...arena} ghost={ghost}>
      <TurnPlanner {...planner} plan={plan} setPlan={setPlan} coach={coach} />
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
  /** Where the form goes. Fights by default; the daily puzzle has its own. */
  submit?: (state: ActionState, form: FormData) => Promise<ActionState>;
  /** Offer the one trap (not in puzzles). */
  traps?: boolean;
  /** Mind games: you're picking blind. `first` says whether you have the initiative this exchange. */
  blind?: { first: boolean };
  /** A new fighter's first Basement fights: the basic moves only, no Surge and no trap. */
  learner?: boolean;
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
  coach,
  submit = lockIn,
  traps = true,
  blind,
  learner = false,
}: PlannerProps & { plan: Action[]; setPlan: (f: (p: Action[]) => Action[]) => void; coach: boolean }) {
  const t = useT();
  const [state, action] = useActionState(submit, null);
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

  const used = plan.filter((p) => p !== "surge").length;
  const surged = plan.includes("surge");
  const done = used >= max + (surged ? 1 : 0) || plan.some((p) => ACTION_INFO[p].endsTurn) || cur[other].hp <= 0;
  const myStyle = STYLE_KEYS.find((k) => edgesMe.includes(k)) ?? null;
  const shown: Action[] = [...BASIC_ACTIONS, ...(myStyle ? [STYLES[myStyle].signature] : []), ...(blind || learner ? [] : (["surge"] as Action[]))];
  const [trap, setTrap] = useState<string>("");
  const canTrap = traps && !blind && !learner && !board[side].trapUsed;
  const trapOptions = TRAPPABLE.filter((a) => !(SIGNATURES as readonly string[]).includes(a) || edgesThem.includes(STYLE_KEYS.find((k) => STYLES[k].signature === a)!));

  // The most they could hit you for on their next turn, from where your plan leaves you.
  const threat = useMemo(() => {
    if (!plan.length || cur[other].hp <= 0) return null;
    const after = playTurn(board, plan, edgesMe, edgesThem).after;
    let best = { dmg: 0, plan: [] as Action[], steps: [] as Step[] };
    for (const p of legalPlans(after, edgesThem, edgesMe)) {
      const t = playTurn(after, p, edgesThem, edgesMe);
      const dmg = t.steps.reduce((s, x) => s + x.damage, 0);
      if (dmg > best.dmg) best = { dmg, plan: p, steps: t.steps };
    }
    return best;
  }, [board, plan, edgesMe, edgesThem, cur, other]);

  const add = (a: Action) => {
    sfx("tap");
    setPlan((p) => [...p, a]);
  };

  const dist = Math.abs(cur.a.pos - cur.b.pos);

  return (
    <form action={action} aria-labelledby="plan-heading">
      <input type="hidden" name="fight_id" value={fightId} />
      {plan.map((p, i) => <input key={i} type="hidden" name="beat" value={p} />)}
      {trap ? <input type="hidden" name="trap" value={trap} /> : null}

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-ink px-3 py-1.5 sm:px-4">
        <h2 id="plan-heading" className="game text-base text-volt">{t("plan.yourMove")}</h2>
        <span className="flex flex-wrap items-center gap-x-2 text-xs font-bold text-paper sm:text-sm">
          <span className="flex items-center gap-1"><Bolt size={10} /> {t("plan.stamina", { n: cur[side].stamina })}</span>
          <span className="text-paper/50">·</span>
          <span>{dist === 1 ? t("plan.apart1") : t("plan.apart", { n: dist })}</span>
          <span className="text-paper/50">·</span>
          <span>{max === 1 ? t("plan.opener") : t("plan.count", { n: plan.length, max })}</span>
        </span>
      </div>
      {coach ? (
        <p className="flex items-start gap-2 border-b-2 border-ink/10 bg-volt-soft px-3 py-1.5 text-xs font-semibold sm:px-4 sm:text-sm">
          <span className="game shrink-0 rounded bg-ink px-1.5 text-[0.6rem] leading-5 text-volt">{t("coach.title")}</span>
          <span>{t(coachTip(cur, side, learner))}</span>
        </p>
      ) : null}

      {/* actions: the dial, or the button grid (Settings) */}
      <div className="controller-dial">
        <MoveDial
          moves={DIAL_ORDER.filter((a) => shown.includes(a)).map((a): DialMove => {
            const why = whyNot(cur, a, edgesMe, plan);
            const preview = !why ? applyAction(cur, a, edgesMe, edgesThem, plan) : null;
            return { action: a, label: label(t, a), cost: costOf(a, edgesMe), why: why ? t(whyKey(why)) : null, effect: preview ? shortEffect(t, preview) : "" };
          })}
          onPick={add}
          full={done}
          ready={plan.length > 0}
          trap={canTrap ? { options: trapOptions, value: trap, set: setTrap } : null}
          labelOf={(a) => label(t, a)}
          queue={plan.filter((p) => p !== "surge")}
          slots={plan.some((p) => ACTION_INFO[p].endsTurn) ? used : max + (surged ? 1 : 0)}
        />
      </div>
      <div className="controller-grid">
        <div className={`grid grid-cols-4 gap-1.5 p-2 sm:grid-cols-6 sm:gap-2 sm:p-3 ${shown.length > 10 ? "lg:grid-cols-11" : "lg:grid-cols-10"}`}>
          {shown.map((a) => {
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
                title={t(`blurb.${a}` as Key)}
                aria-label={`${label(t, a)}: ${cost}⚡. ${preview ? effectText(t, preview, edgesMe) : t(whyKey(why!))}. ${t(`blurb.${a}` as Key)}`}
                className="flex flex-col items-center rounded-xl border-[2.5px] border-ink px-0.5 pb-1 pt-1.5 text-center transition-transform enabled:hover:-translate-y-0.5 disabled:opacity-35"
                style={{ background: MOVE_COLOR[a], boxShadow: why ? "none" : "2px 2px 0 #000" }}
              >
                <MoveIcon move={a} size={24} />
                <span className="game mt-0.5 text-[0.62rem] leading-none sm:text-xs" style={{ color: dark ? "#fff" : "#000", WebkitTextStroke: dark && t.locale !== "ar" ? "0.6px #000" : undefined }}>
                  {label(t, a)}
                </span>
                <span className="mt-1 max-w-full truncate rounded bg-card/90 px-1 text-[0.58rem] font-bold leading-4 text-ink sm:text-[0.65rem]">
                  {cost}⚡ {preview ? shortEffect(t, preview) : t(whyKey(why!))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {blind ? (
        <p className="border-t-2 border-dashed border-ink/20 px-3 py-2 text-xs font-semibold sm:px-4 sm:text-sm" role="note">
          {blind.first ? t("mind.first", { name: them.name }) : t("mind.second", { name: them.name })}
        </p>
      ) : null}

      {/* the trap: secret, once per fight; the warning when theirs is armed */}
      {board[other].trap || canTrap ? (
        <div className={`flex-wrap items-center gap-x-3 gap-y-1.5 border-t-2 border-dashed border-ink/20 px-3 py-2 text-xs font-semibold sm:px-4 sm:text-sm ${board[other].trap ? "flex" : "controller-grid flex"}`}>
          {board[other].trap ? (
            <span className="rounded-md border-2 border-ink bg-p2-soft px-2 py-0.5 font-bold">{t("trap.theirs", { name: them.name })}</span>
          ) : null}
          {canTrap ? (
            <label className="controller-grid flex flex-wrap items-center gap-2">
              <span>{t("trap.set")}</span>
              <select value={trap} onChange={(e) => setTrap(e.target.value)} className="field w-auto py-1 text-xs sm:text-sm">
                <option value="">{t("trap.none")}</option>
                {trapOptions.map((a) => (
                  <option key={a} value={a}>{label(t, a)}</option>
                ))}
              </select>
              <span className="text-muted">{t("trap.hint")}</span>
            </label>
          ) : null}
        </div>
      ) : null}

      {/* what the plan does, and commit */}
      <div className="sticky bottom-0 z-10 flex flex-col gap-2 border-t-2 border-dashed border-ink/20 bg-card px-3 py-2 sm:static sm:flex-row sm:items-center sm:px-4">
        <div className="min-w-0 flex-1 space-y-1">
          {steps.length ? (
            <ol className="space-y-0.5">
              {steps.map((s, i) => (
                <li key={i} className="flex items-start gap-1.5 text-xs font-semibold sm:text-sm">
                  <span className="game mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border-2 border-ink bg-volt text-[0.6rem]">{i + 1}</span>
                  <span>
                    {narrateIn(t, s, me.name, them.name)} <span className="text-muted">{effectText(t, s, edgesMe)}</span>
                    {comboNote(t, s, discovered)}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-xs font-medium text-muted sm:text-sm">{t("plan.pick")}</p>
          )}
          {threat ? (
            <p className={`rounded-md border-2 border-ink px-2 py-0.5 text-xs font-bold sm:text-sm ${threat.dmg >= 20 ? "bg-p2-soft" : "bg-paper"}`}>
              {threat.dmg
                ? t("plan.threat", { name: them.name, n: threat.dmg, plan: threat.plan.map((x) => label(t, x).toLowerCase()).join(" + ") })
                : t("plan.noThreat", { name: them.name })}
              {threat.dmg && threatText(t, threat.steps, threat.plan, edgesThem) ? <span className="block font-semibold">{threatText(t, threat.steps, threat.plan, edgesThem)}</span> : null}
            </p>
          ) : null}
          {state?.error ? <p role="alert" className="text-sm font-bold text-blood">{localizeMessage(t.locale, state.error)}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {plan.length ? (
            <button type="button" onClick={() => setPlan((p) => p.slice(0, -1))} className="text-sm font-bold text-muted underline underline-offset-4">
              {t("plan.undo")}
            </button>
          ) : null}
          <CommitButton ready={plan.length > 0} full={done} />
        </div>
      </div>
    </form>
  );
}

function shortEffect(t: T, s: Step): string {
  if (s.damage) return t("eff.dmg", { n: s.damage });
  const has = (k: string) => s.tags.some((x) => x.kind === k);
  if (s.action === "feint") return has("guard_broken") ? t("eff.breaks") : t("eff.nothing");
  if (s.action === "shove") return has("guard_broken") ? t("eff.pushBreak") : t("eff.push");
  if (s.action === "grapple") return t("eff.ties");
  if (s.action === "block") return t("eff.cover");
  if (s.action === "rest") return t("eff.breath");
  if (s.action === "parry") return t("eff.parry");
  if (s.action === "surge") return t("eff.surge");
  if (s.action === "advance") return t("eff.closer");
  if (s.action === "retreat") return t("eff.away");
  if (has("parried")) return t("bit.parried");
  return has("guarded") ? t("eff.dmg", { n: 0 }) : "";
}

/** Your own step, so your edges: in ropes week the ropes say +8. */
function effectText(t: T, s: Step, edgesMe: readonly Edge[]): string {
  const has = (k: string) => s.tags.some((x) => x.kind === k);
  const bits: string[] = [];
  if (s.damage || ["strike", "heavy", "grapple", "long_jab", "throw", "charge"].includes(s.action)) bits.push(t("bit.damage", { n: s.damage }));
  if (has("trapped")) return `(${t("bit.trapped")})`;
  if (has("parried")) bits.push(t("bit.parried"));
  if (has("guarded")) bits.push(t("bit.guard"));
  if (has("ropes")) bits.push(t("bit.ropes", { n: ropesBonusOf(edgesMe) }));
  if (has("open")) bits.push(t("bit.open", { n: RING.openBonus }));
  if (has("flow")) bits.push(t("bit.flow"));
  if (has("counter")) bits.push(t("bit.counter"));
  if (has("finisher")) bits.push(t("bit.finisher"));
  if (has("counter_ready")) bits.push(t("bit.counterReady"));
  if (s.action === "heavy") bits.push(t("bit.leavesOpen"));
  if (has("tied")) bits.push(t("bit.tied"));
  if (has("drained")) bits.push(t("bit.drained"));
  if (has("swapped")) bits.push(t("bit.swapped"));
  if (has("momentum")) bits.push(t("bit.momentum"));
  return bits.length ? `(${bits.join(t.locale === "ar" ? "، " : ", ")})` : "";
}

function comboNote(t: T, s: Step, discovered: string[]) {
  const c = s.tags.find((x) => x.kind === "combo");
  if (!c || c.kind !== "combo") return null;
  return discovered.includes(c.combo) ? (
    <span className="ms-1 rounded border-2 border-ink bg-bruise px-1 text-xs text-white">{NAMED_COMBOS[c.combo as NamedCombo].label}</span>
  ) : (
    <span className="ms-1 text-xs font-bold text-bruise">{t("plan.secret", { n: RING.comboBonus })}</span>
  );
}

function CommitButton({ ready, full }: { ready: boolean; full: boolean }) {
  const { pending } = useFormStatus();
  const t = useT();
  return (
    <button type="submit" className="btn flex-1 py-2.5 text-base sm:min-w-52 sm:flex-none" disabled={!ready || pending}>
      {pending ? t("plan.moving") : !ready ? t("plan.pickFirst") : full ? t("plan.commit") : t("plan.endHere")}
    </button>
  );
}
