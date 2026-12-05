"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { dramaFor, type Drama } from "@/lib/game/drama";
import { RingFighter, poseFor } from "./ring-fighter";
import { FighterAvatar, MoveToken, RankBadge } from "@/components/game-ui";
import { HealthBar, StaminaBar } from "@/components/health-bar";
import { NAMED_COMBOS, RING, RULES, fillNarration, loadout, onRopes, SKILL_INFO, turnsLeftFor, type Action, type BeatTag, type Board, type Fighter, type Side } from "@/lib/game/engine";
import { getSettings, onSettings, sfx, type Sfx } from "@/lib/audio/sound";
import { voiceKey, voiceTrigger } from "@/lib/game/voices";
import { useT } from "@/lib/i18n/client";
import { reducedMotion } from "@/lib/motion";
import type { Key } from "@/lib/i18n/dict";
import { narrateIn } from "@/lib/i18n/narrate";
import { stepsFromRows, type ArenaStep } from "@/lib/game/steps";

export interface ArenaFighter {
  handle: string;
  name: string;
  respect: number;
  skills: string[];
  tag?: "House" | "Ghost";
  isYou: boolean;
  avatar_style?: number;
  style?: string | null;
}

const STEP_MS = 1500;
/** A named combo gets the stage to itself for a moment longer. */
const COMBO_EXTRA_MS = 1000;
const stepMs = (st: ArenaStep | undefined) => STEP_MS + (st?.tags.some((x) => x.kind === "combo") ? COMBO_EXTRA_MS : 0);
/** A beat of stillness after the last hit before the result lands, so a knockout never comes out of nowhere. */
const RESULT_PAUSE_MS = 1100;

function stepSounds(s: ArenaStep) {
  const has = (k: BeatTag["kind"]) => s.tags.some((t) => t.kind === k);
  if (has("counter")) sfx("counter");
  const delay = has("counter") ? 0.12 : 0;
  const map: Partial<Record<Action, Sfx>> = { strike: "strike", heavy: "heavy", grapple: "grapple", feint: "feint", block: "block", shove: "grapple", rest: "standoff", advance: "tap", retreat: "tap", long_jab: "strike", throw: "grapple", parry: "block", charge: "heavy", surge: "flow" };
  sfx(has("guarded") ? "block" : map[s.action] ?? "tap", delay);
  if (has("flow")) sfx("flow", delay + 0.15);
  if (has("combo")) {
    sfx("combo", delay + 0.2);
    sfx("crowd", delay + 0.7);
  }
  else if (s.damage >= 18) sfx("crowd", delay + 0.05);
}

/**
 * The fight as a game screen: HUD on top, then the ring, seven squares wide.
 * The latest turn replays action by action; a turn this browser hasn't seen
 * plays by itself. With reduced motion it still steps through, without the bounces.
 */
export interface ArenaProps {
  fightId: string;
  status: string;
  turn: number;
  toMove: Side;
  a: ArenaFighter;
  b: ArenaFighter;
  board: Board;
  before: Board | null; // the board before the first of those steps
  steps: ArenaStep[]; // the latest turns (yours and theirs), in order
  result: { winner: Side | null; reason: string } | null;
  ghost?: Board | null; // where your planned turn leaves both fighters
  children?: React.ReactNode; // your turn's controls, or what you're waiting on: right under the ring
}

export function Arena({
  ghost,
  children,
  fightId,
  status,
  turn,
  toMove,
  a,
  b,
  board,
  before,
  steps,
  result,
}: ArenaProps) {
  const t = useT();
  const last = steps.length - 1;
  const [frame, setFrame] = useState(last);
  const [playing, setPlaying] = useState(false);
  const timers = useRef<number[]>([]);
  const stageRef = useRef<HTMLDivElement>(null);
  const latestRound = steps.at(-1)?.round ?? 0;
  const seenKey = `uc:seen:${fightId}`;

  const stop = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  // The page re-renders whenever the live connection catches up, which hands us a new
  // `steps` array even when nothing changed. Read it through a ref so a re-render never
  // restarts (or cuts short) a replay that's already running.
  const stepsRef = useRef(steps);
  stepsRef.current = steps;
  const playingRef = useRef(false);
  const scheduledTo = useRef(-1); // last step index with a timer
  const queueEnd = useRef(0); // when the scheduled steps finish (performance.now())

  // Mark a step as watched only once it's actually on screen, so a replay cut off by a
  // re-mount or a closed tab starts again from the first step you didn't see.
  const showStep = (i: number) => {
    setFrame(i);
    const r = stepsRef.current[i]?.round;
    if (r === undefined) return;
    try {
      if (Number(window.localStorage.getItem(seenKey) ?? 0) < r) window.localStorage.setItem(seenKey, String(r));
    } catch {}
  };

  const finishAt = (at: number) => {
    timers.current.push(
      window.setTimeout(() => {
        playingRef.current = false;
        setPlaying(false);
      }, Math.max(0, at - performance.now()) + RESULT_PAUSE_MS),
    );
  };

  // Plays steps[from..] in order. `from` is the first step this browser hasn't seen,
  // so after your move you watch your own hits land, then their answer.
  const [start, setStart] = useState(0);
  const play = useCallback((from = 0) => {
    stop();
    const all = stepsRef.current;
    if (!all.length) return;
    // Reduced motion still steps through the fight (who moved where, what landed):
    // only the bounces, lunges and shakes are skipped, by the CSS.
    const reduce = reducedMotion();
    stageRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
    const first = Math.max(0, Math.min(from, all.length - 1));
    setStart(first);
    playingRef.current = true;
    setPlaying(true);
    setFrame(-1);
    const t0 = performance.now() + 450;
    let at = t0;
    for (let i = first; i < all.length; i++) {
      const when = at;
      timers.current.push(window.setTimeout(() => showStep(i), Math.max(0, when - performance.now())));
      at += stepMs(all[i]);
    }
    scheduledTo.current = all.length - 1;
    queueEnd.current = at;
    finishAt(queueEnd.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seenKey]);

  /** New steps arrived while a replay is running (their answer came in): queue them after it. */
  const extend = useCallback(() => {
    const all = stepsRef.current;
    if (scheduledTo.current >= all.length - 1) return;
    // Drop the pending "finished" timer and push the new steps on the end.
    const finish = timers.current.pop();
    if (finish !== undefined) window.clearTimeout(finish);
    for (let i = scheduledTo.current + 1; i < all.length; i++) {
      const at = queueEnd.current;
      timers.current.push(window.setTimeout(() => showStep(i), Math.max(0, at - performance.now())));
      queueEnd.current = at + stepMs(all[i]);
    }
    scheduledTo.current = all.length - 1;
    finishAt(queueEnd.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seenKey]);

  useEffect(() => {
    let seen = 0;
    try {
      seen = Number(window.localStorage.getItem(seenKey) ?? 0);
    } catch {}
    if (latestRound > seen) {
      if (playingRef.current) extend();
      else {
        const firstNew = stepsRef.current.findIndex((st) => st.round > seen);
        play(firstNew === -1 ? 0 : firstNew);
      }
    } else if (!playingRef.current) {
      setFrame(stepsRef.current.length - 1);
    }
  }, [latestRound, seenKey, play, extend]);

  useEffect(
    () => () => {
      stop();
      playingRef.current = false;
    },
    [],
  );

  const cur = frame >= 0 ? steps[frame] : null;
  const wasPlaying = useRef(false);
  useEffect(() => {
    if (playing && cur) stepSounds(cur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, playing]);
  useEffect(() => {
    if (wasPlaying.current && !playing && result) sfx(result.reason === "knockout" ? "ko" : "bell");
    wasPlaying.current = playing;
  }, [playing, result]);

  const startBoard = start > 0 ? steps[start - 1].board : before;
  const show: Board = cur ? cur.board : playing && startBoard ? startBoard : board;
  const showKo = result && !playing && (frame === last || !steps.length);
  const drama = playing ? dramaFor(steps, frame, startBoard) : null;
  // Whoever lost health on this beat: usually the target, but the mover when they walk into a trap.
  const prev: Board | null = frame > 0 ? steps[frame - 1].board : startBoard;
  const hurt: Side | null = cur && prev ? (cur.board.a.hp < prev.a.hp ? "a" : cur.board.b.hp < prev.b.hp ? "b" : null) : null;

  // House fighters talk. Never in the server's HTML: the line appears only after
  // mount and only if this browser hasn't muted it, so mute can't flash a line.
  const [voicesOn, setVoicesOn] = useState(false);
  useEffect(() => {
    setVoicesOn(getSettings().voices);
    const off = onSettings((s) => setVoicesOn(s.voices));
    return () => {
      off();
    };
  }, []);
  const houseSide: Side | null = a.tag === "House" ? "a" : b.tag === "House" ? "b" : null;
  const finishing = result && (result.reason === "knockout" || result.reason === "decision") && frame === last ? { winner: result.winner } : null;
  const vKey =
    voicesOn && houseSide && cur
      ? voiceKey(fightId, cur, houseSide, (houseSide === "a" ? a : b).handle, voiceTrigger(cur, prev, houseSide, finishing))
      : null;
  const them = houseSide === "a" ? b : a;

  return (
    <section aria-label="Arena" className="card-game-lg overflow-clip">
      {/* HUD */}
      <div dir="ltr" className="grid grid-cols-[1fr_auto_1fr] items-start gap-2 border-b-[3px] border-ink p-3 sm:gap-5 sm:px-4 sm:py-3">
        <HudSide f={a} side="p1" state={show.a} hit={hurt === "a"} frameKey={`${frame}`} active={status === "active" && toMove === "a" && !playing} />
        <div className="flex size-14 flex-col items-center justify-center rounded-full border-[3px] border-ink bg-volt sm:size-16" style={{ boxShadow: "3px 3px 0 #000" }}>
          {status === "finished" ? (
            <span className="game text-sm">{result?.reason === "knockout" ? t("arena.ko") : t("arena.end")}</span>
          ) : status === "pending" ? (
            <span className="game text-lg">{t("arena.vs")}</span>
          ) : (
            <>
              <span className="text-[0.55rem] font-bold leading-none text-muted">{t("arena.turn")}</span>
              <span className="game text-2xl leading-none">{Math.min(turn, RULES.maxTurns)}</span>
              <span className="text-[0.55rem] font-bold leading-none text-muted">{t("arena.of", { n: RULES.maxTurns })}</span>
            </>
          )}
        </div>
        <HudSide f={b} side="p2" state={show.b} hit={hurt === "b"} frameKey={`${frame}`} active={status === "active" && toMove === "b" && !playing} />
      </div>

      {/* The ring */}
      <div ref={stageRef} className="relative bg-card pb-11 pt-2" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, rgba(0,0,0,0.07) 1.2px, transparent 1.4px)", backgroundSize: "14px 14px" }}>
        <div key={`shake-${frame}`} className={`relative mx-3 sm:mx-6 ${cur && cur.damage >= 18 ? "a-shake" : ""}`}>
          <Ring board={show} a={a} b={b} cur={cur} frame={frame} hurt={hurt} ghost={!playing && frame === last ? ghost : null} ended={showKo ? result : null} />
          {cur ? (
            <span
              className="game absolute left-0 top-0 z-10 rounded-lg border-2 border-ink px-2 py-0.5 text-xs text-white sm:text-sm"
              style={{ background: cur.actor === "a" ? "#1a8cff" : "#ff3341" }}
            >
              {(cur.actor === "a" ? a : b).isYou ? t("arena.yourMove") : t("arena.nameMove", { name: (cur.actor === "a" ? a : b).name })}
            </span>
          ) : null}
          {cur ? <Banner key={`banner-${frame}`} step={cur} a={a} b={b} /> : null}
          {vKey && houseSide ? (
            <VoiceBubble key={`voice-${frame}`} side={houseSide} name={(houseSide === "a" ? a : b).name} text={t(vKey as Key, { them: them.name })} />
          ) : null}
          {drama ? <DramaCallout key={`drama-${frame}`} d={drama} a={a} b={b} /> : null}
          {playing && cur ? <ComboFlash key={`combo-${frame}`} step={cur} a={a} b={b} /> : null}
          {showKo ? (
            <div className="a-ko-clear absolute inset-0 flex items-center justify-center bg-card/70">
              <p className="a-ko display-pop text-center text-6xl sm:text-7xl" style={{ color: result!.winner === "a" ? "#1a8cff" : result!.winner === "b" ? "#ff3341" : "#000" }}>
                {result!.reason === "knockout" ? t("result.ko") : result!.reason === "towel" ? t("result.towel") : result!.reason === "forfeit" ? t("result.forfeit") : result!.winner ? t("result.decision") : t("result.draw")}
              </p>
            </div>
          ) : null}
        </div>

        {/* narration + controls */}
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 border-t-2 border-ink/10 bg-card/95 px-3 py-1.5">
          <span className="flex gap-1" aria-hidden>
            {steps.map((x, i) => (
              <span key={x.round} className={`size-2.5 rounded-full border-[1.5px] border-ink ${i > 0 && steps[i - 1].turn !== x.turn ? "ml-1.5" : ""} ${i <= frame ? (x.actor === "a" ? "bg-p1" : "bg-p2") : "bg-card"}`} />
            ))}
          </span>
          <p className="min-w-0 flex-1 truncate text-xs font-bold sm:text-sm" aria-live="polite">
            {cur
              ? narrateIn(t, cur, cur.actor === "a" ? a.name : b.name, cur.actor === "a" ? b.name : a.name)
              : steps.length
                ? t("arena.replayHint")
                : status === "pending"
                  ? t("arena.waitingBell")
                  : t("arena.opens", { name: toMove === "a" ? a.name : b.name })}
          </p>
          {steps.length ? (
            <button type="button" onClick={() => play(0)} disabled={playing} className="rounded-lg border-2 border-ink bg-volt px-2 py-0.5 text-xs font-bold disabled:opacity-50">
              {playing ? t("arena.playing") : t("arena.replay")}
            </button>
          ) : null}
        </div>
      </div>
      {status === "active" ? <FinalTurns turn={turn} toMove={toMove} a={a} b={b} board={board} /> : null}
      {children ? <div className="border-t-[3px] border-ink">{children}</div> : null}
    </section>
  );
}

/** A house fighter's line, in a speech bubble over their corner. */
function VoiceBubble({ side, name, text }: { side: Side; name: string; text: string }) {
  return (
    <p
      role="note"
      aria-label={`${name}: ${text}`}
      className={`a-voice absolute top-8 z-20 max-w-[70%] rounded-2xl border-2 border-ink bg-card px-3 py-1.5 text-xs font-bold shadow-[3px_3px_0_#000] sm:text-sm ${side === "a" ? "left-1 rounded-tl-none" : "right-1 rounded-tr-none"}`}
    >
      &ldquo;{text}&rdquo;
    </p>
  );
}

/**
 * The last few turns: say plainly that no knockout means a decision on health,
 * who is ahead, and how many turns the viewer has left to change it.
 */
export function FinalTurns({ turn, toMove, a, b, board }: { turn: number; toMove: Side; a: ArenaFighter; b: ArenaFighter; board: Board }) {
  const t = useT();
  const left = RULES.maxTurns - turn + 1; // turns still to play, this one included
  if (left > 4 || left < 1) return null;
  const me: Side | null = a.isYou ? "a" : b.isYou ? "b" : null;
  const share = (s: Side) => board[s].hp / board[s].maxHp;
  let line: string;
  if (me) {
    const mine = turnsLeftFor(turn, toMove, me);
    const them: Side = me === "a" ? "b" : "a";
    const gap = board[me].hp - board[them].hp;
    const lead = Math.abs(share(me) - share(them)) < 1e-9 ? t("final.level") : share(me) > share(them) ? t("final.up", { n: Math.abs(gap) }) : t("final.down", { n: Math.abs(gap) });
    line = mine === 0 ? t("final.noneLeft", { lead }) : t(mine === 1 ? "final.yoursOne" : "final.yours", { n: mine, lead });
  } else {
    line = t("final.watch", { n: left });
  }
  return (
    <p role="status" className="border-t-[3px] border-ink bg-volt-soft px-3 py-2 text-sm font-bold">
      {line}
    </p>
  );
}

/** The seven squares, both fighters standing on theirs, with what each of them is carrying. */
export function Ring({
  board,
  a,
  b,
  cur,
  frame = 0,
  ghost,
  hurt,
  ended,
}: {
  board: Board;
  a: ArenaFighter;
  b: ArenaFighter;
  cur?: ArenaStep | null;
  frame?: number;
  ghost?: Board | null;
  hurt?: Side | null;
  /** The fight is over and the result is showing: the winner celebrates, a knocked-out loser stays down. */
  ended?: { winner: Side | null; reason: string } | null;
}) {
  const t = useT();
  const cells = Array.from({ length: RING.squares }, (_, i) => i);
  const pct = (pos: number) => `${((pos + 0.5) / RING.squares) * 100}%`;
  return (
    <div className="relative" dir="ltr">
      <div className="relative h-28 sm:h-36">
        {/* fighters */}
        {(["a", "b"] as const).map((side) => {
          const f = board[side];
          const who = side === "a" ? a : b;
          const acting = cur?.actor === side;
          const hit = hurt !== undefined ? hurt === side : !!cur && cur.damage > 0 && cur.actor !== side;
          const anim = acting && cur && cur.damage > 0 ? (side === "a" ? "a-lunge-right" : "a-lunge-left") : hit ? "a-recoil" : "";
          return (
            <div
              key={side}
              className="absolute bottom-0 -translate-x-1/2 transition-[left] duration-500 ease-out motion-reduce:transition-none"
              style={{ left: pct(f.pos), ["--recoil" as string]: side === "a" ? "-12px" : "12px", ["--tilt" as string]: side === "a" ? "-4deg" : "4deg" } as React.CSSProperties}
            >
              <StatusChips f={f} side={side} />
              <div key={`f-${side}-${frame}`} className={`relative origin-bottom scale-[0.72] sm:scale-100 ${anim}`}>
                <span className={`block ${who.tag === "Ghost" ? "opacity-60" : ""}`}>
                  <span className={`block ${side === "b" ? "-scale-x-100" : ""}`}>
                    <RingFighter
                      handle={who.handle}
                      face={who.avatar_style}
                      side={side === "a" ? "p1" : "p2"}
                      phase={side === "a" ? 0 : 1.1}
                      pose={poseFor({
                        acting: !!acting,
                        action: acting ? cur?.action : null,
                        hit: !!hit && !ended,
                        knockedOut: !!ended && ended.reason === "knockout" && ended.winner !== null && ended.winner !== side,
                        won: !!ended && ended.winner === side,
                        guard: f.guard,
                        stamina: f.stamina,
                        hpShare: f.hp / f.maxHp,
                      })}
                    />
                  </span>
                </span>
                {acting && cur ? (
                  <span key={`tok-${frame}`} className={`absolute -top-2 ${side === "a" ? "left-full a-fly-left" : "right-full a-fly-right"}`}>
                    <MoveToken move={cur.action} size={34} />
                  </span>
                ) : null}
                {hit && cur ? (
                  <span className="a-float game pointer-events-none absolute left-1/2 top-0 text-2xl sm:text-3xl" style={{ color: "#e8202f", WebkitTextStroke: "1.5px #000" }}>
                    −{cur.damage}
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
        {/* where they'll be after your plan */}
        {ghost
          ? (["a", "b"] as const)
              .filter((side) => ghost[side].pos !== board[side].pos)
              .map((side) => (
                <div key={`ghost-${side}`} className="pointer-events-none absolute bottom-0 -translate-x-1/2 opacity-35" style={{ left: pct(ghost[side].pos) }}>
                  <span className="block origin-bottom scale-[0.72] sm:scale-100"><span className={`block ${side === "b" ? "-scale-x-100" : ""}`}>
                    <RingFighter handle={(side === "a" ? a : b).handle} face={(side === "a" ? a : b).avatar_style} side={side === "a" ? "p1" : "p2"} pose="idle" ghost />
                  </span></span>
                </div>
              ))
          : null}
      </div>
      {/* canvas floor: squares and ropes */}
      <div className="relative -mt-3 flex h-9 overflow-hidden rounded-lg border-[3px] border-ink" style={{ transform: "perspective(420px) rotateX(42deg)", transformOrigin: "50% 0%", boxShadow: "0 6px 0 #000" }} aria-hidden>
        {cells.map((i) => {
          const rope = i === 0 || i === RING.squares - 1;
          const occupied = board.a.pos === i ? "a" : board.b.pos === i ? "b" : null;
          return (
            <span
              key={i}
              className={`flex flex-1 items-center justify-center border-ink text-[0.6rem] font-bold ${i ? "border-l-2" : ""}`}
              style={{ background: occupied === "a" ? "#d6eaff" : occupied === "b" ? "#ffd9dc" : rope ? "#f1e3c6" : "#fff" }}
            >
              {rope ? <span className="text-muted">{t("arena.ropes")}</span> : null}
            </span>
          );
        })}
      </div>
      <p className="sr-only">
        {a.name} on square {board.a.pos + 1}, {b.name} on square {board.b.pos + 1}, {Math.abs(board.a.pos - board.b.pos)} apart.
      </p>
    </div>
  );
}

function StatusChips({ f, side }: { f: Fighter; side: Side }) {
  const chips: { text: string; bg: string; fg?: string; title: string }[] = [];
  const t = useT();
  if (f.guard) chips.push({ text: t("chip.guard"), bg: "#12a150", fg: "#fff", title: t("chip.guard.t") });
  if (f.counter) chips.push({ text: t("chip.counter"), bg: "#ffd21f", title: t("chip.counter.t") });
  if (f.open) chips.push({ text: t("chip.open"), bg: "#ff3341", fg: "#fff", title: t("chip.open.t") });
  if (f.tied) chips.push({ text: t("chip.tied"), bg: "#7a3ff2", fg: "#fff", title: t("chip.tied.t") });
  if (onRopes(f)) chips.push({ text: t("chip.ropes"), bg: "#000", fg: "#fff", title: t("chip.ropes.t") });
  if (f.trap) chips.push({ text: t("chip.trap"), bg: "#ff7a1a", title: t("chip.trap.t") });
  if (!chips.length) return <div className="h-5" />;
  return (
    <div className={`mb-1 flex h-5 justify-center gap-0.5 whitespace-nowrap ${side === "a" ? "" : ""}`}>
      {chips.map((c) => (
        <span key={c.text} title={c.title} className="rounded border-[1.5px] border-ink px-1 text-[0.55rem] font-bold leading-4 sm:text-[0.6rem]" style={{ background: c.bg, color: c.fg ?? "#000" }}>
          {c.text}
        </span>
      ))}
    </div>
  );
}

function HudSide({ f, side, state, hit, frameKey, active }: { f: ArenaFighter; side: "p1" | "p2"; state: Fighter; hit: boolean; frameKey: string; active: boolean }) {
  const t = useT();
  const right = side === "p2";
  return (
    <div key={hit ? `hud-${frameKey}` : "hud"} className={`min-w-0 ${hit ? "land" : ""}`}>
      <div className={`flex items-center gap-2 ${right ? "flex-row-reverse text-right" : ""}`}>
        <span className={f.tag === "Ghost" ? "opacity-60" : ""}>
          <FighterAvatar handle={f.handle} face={f.avatar_style} side={side} size={36} />
        </span>
        <div className="min-w-0">
          <p className="game truncate text-sm leading-tight sm:text-lg">{f.tag === "Ghost" ? t("arena.ghostOf", { name: f.name }) : f.name}</p>
          <div className={`flex flex-wrap items-center gap-1 ${right ? "justify-end" : ""}`}>
            <span className="game rounded border-[1.5px] border-ink px-1 text-[0.55rem] text-white" style={{ background: right ? "#ff3341" : "#1a8cff" }}>
              {right ? "P2" : "P1"}
            </span>
            {f.isYou ? <span className="rounded border-[1.5px] border-ink bg-volt px-1 text-[0.55rem] font-bold">{t("arena.you")}</span> : null}
            {f.tag ? <span className="rounded border-[1.5px] border-ink bg-paper px-1 text-[0.55rem] font-bold">{f.tag === "Ghost" ? t("arena.ghost") : t("arena.house")}</span> : null}
            {active ? <span className="game rounded border-[1.5px] border-ink bg-ink px-1 text-[0.55rem] text-volt">{t("arena.toMove")}</span> : null}
            <span className="hidden sm:inline"><RankBadge respect={f.respect} size="sm" /></span>
            {loadout(f.skills).map((sk) => (
              <span key={sk} title={SKILL_INFO[sk].blurb} className="hidden rounded border-[1.5px] border-ink bg-bruise-soft px-1 text-[0.6rem] font-bold md:inline">
                {SKILL_INFO[sk].label}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-2 space-y-1.5">
        <HealthBar hp={state.hp} maxHp={state.maxHp} side={side} label={`${f.name} health`} />
        <StaminaBar stamina={state.stamina} side={side} />
        <div className={`flex items-center gap-1 ${right ? "justify-end" : ""}`} title={t("hud.momentum.t")}>
          <span className="text-[0.6rem] font-bold text-muted">{t("hud.momentum")}</span>
          {Array.from({ length: RING.maxMomentum }, (_, i) => (
            <span key={i} className={`inline-block size-2.5 shrink-0 rotate-45 border-[1.5px] border-ink ${i < state.momentum ? "bg-volt" : "bg-card"}`} />
          ))}
          {f.style ? <span className="ms-1 rounded border-[1.5px] border-ink bg-paper px-1 text-[0.55rem] font-bold">{t(`style.${f.style}` as Key)}</span> : null}
        </div>
      </div>
    </div>
  );
}

function Banner({ step, a, b }: { step: ArenaStep; a: ArenaFighter; b: ArenaFighter }) {
  const t = useT();
  const who = step.actor === "a" ? a.name : b.name;
  const combo = step.tags.find((t) => t.kind === "combo");
  const has = (k: BeatTag["kind"]) => step.tags.some((t) => t.kind === k);
  const main = has("trapped")
    ? { text: t("banner.trapped"), bg: "#000", fg: "#fff" }
    : combo && combo.kind === "combo"
    ? { text: `${NAMED_COMBOS[combo.combo].label}!`, bg: "#7a3ff2", fg: "#fff" }
    : has("parried")
      ? { text: t("banner.parried"), bg: "#12a150", fg: "#fff" }
    : has("surge")
      ? { text: t("banner.surge"), bg: "#ffd21f", fg: "#000" }
    : has("swapped")
      ? { text: t("banner.thrown"), bg: "#ff7a1a", fg: "#000" }
    : has("counter")
      ? { text: t("banner.counter"), bg: step.actor === "a" ? "#1a8cff" : "#ff3341", fg: "#fff" }
      : has("guard_broken")
        ? { text: t("banner.guardBroken"), bg: "#ff7a1a", fg: "#000" }
        : has("guarded")
          ? { text: t("banner.guarded"), bg: "#12a150", fg: "#fff" }
          : has("counter_ready")
            ? { text: t("banner.counterReady"), bg: "#ffd21f", fg: "#000" }
            : has("flow")
              ? { text: t("banner.flow"), bg: "#ffd21f", fg: "#000" }
              : null;
  if (!main) return null;
  return (
    <div className="a-banner game absolute left-1/2 top-0 z-10 whitespace-nowrap rounded-xl border-[3px] border-ink px-3 py-1 text-center text-base sm:text-xl" style={{ background: main.bg, color: main.fg, boxShadow: "3px 3px 0 #000" }}>
      {main.text}
      <span className="block text-[0.6rem] leading-none opacity-80">{who}</span>
    </div>
  );
}

function DramaCallout({ d, a, b }: { d: { kind: Drama; side: Side }; a: ArenaFighter; b: ArenaFighter }) {
  const t = useT();
  const who = d.side === "a" ? a : b;
  const bg = d.kind === "comeback" ? "#7a3ff2" : d.kind === "desperate" ? "#ff3341" : d.kind === "cornered" ? "#ff7a1a" : d.kind === "lead" ? (d.side === "a" ? "#1a8cff" : "#ff3341") : "#000";
  return (
    <div className="a-banner game pointer-events-none absolute bottom-1 left-1/2 z-10 whitespace-nowrap rounded-lg border-[2.5px] border-ink px-2.5 py-0.5 text-center text-sm text-white sm:text-base" style={{ background: bg, boxShadow: "2px 2px 0 #000" }}>
      {t(`drama.${d.kind}` as Key)} <span className="text-[0.7rem] opacity-85">{who.name}</span>
    </div>
  );
}

/** A named combo landing: the ring goes dark, the name slams in, the crowd lifts. */
function ComboFlash({ step, a, b }: { step: ArenaStep; a: ArenaFighter; b: ArenaFighter }) {
  const combo = step.tags.find((x) => x.kind === "combo");
  if (!combo || combo.kind !== "combo") return null;
  const who = step.actor === "a" ? a : b;
  return (
    <div className="a-combo pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center rounded-xl" style={{ background: "rgba(20,10,40,0.82)" }} aria-hidden>
      <p className="text-xs font-bold uppercase tracking-[0.3em] text-volt">Combo</p>
      <p className="a-combo-name display-pop text-center text-4xl text-white sm:text-6xl">{NAMED_COMBOS[combo.combo].label}</p>
      <p className="mt-1 text-sm font-bold text-white/85">{who.name}</p>
    </div>
  );
}
