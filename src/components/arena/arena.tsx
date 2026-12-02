"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FighterAvatar, MoveToken, RankBadge } from "@/components/game-ui";
import { HealthBar, StaminaBar } from "@/components/health-bar";
import { NAMED_COMBOS, RULES, fillNarration, loadout, SKILL_INFO, type BeatTag, type Move, type NamedCombo } from "@/lib/game/engine";
import { sfx, type Sfx } from "@/lib/audio/sound";

/** The sounds for one beat: the move that won it, then anything special. */
function beatSounds(cur: ArenaBeat) {
  const winner = cur.exchange === "a" ? cur.move_a : cur.exchange === "b" ? cur.move_b : null;
  const loser = cur.exchange === "a" ? cur.move_b : cur.exchange === "b" ? cur.move_a : null;
  if (cur.tags.some((t) => t.kind === "counter")) sfx("counter");
  const delay = cur.tags.some((t) => t.kind === "counter") ? 0.12 : 0;
  if (winner && winner !== "stumble") sfx(winner as Sfx, delay);
  else if (cur.exchange === "trade") sfx("trade", delay);
  else sfx("standoff", delay);
  if (loser === "stumble") sfx("stumble", delay + 0.1);
  if (cur.tags.some((t) => t.kind === "flow")) sfx("flow", delay + 0.15);
  if (cur.tags.some((t) => t.kind === "combo")) sfx("combo", delay + 0.2);
  else if (cur.damage_to_a + cur.damage_to_b >= 20) sfx("crowd", delay + 0.05);
}

export interface ArenaFighter {
  handle: string;
  name: string;
  respect: number;
  skills: string[];
  tag?: "House" | "Ghost";
  isYou: boolean;
}
export interface ArenaState { hp: number; maxHp: number; stamina: number }
export interface ArenaBeat {
  round: number;
  turn: number;
  beat: number;
  move_a: Move | "stumble";
  move_b: Move | "stumble";
  damage_to_a: number;
  damage_to_b: number;
  exchange: "a" | "b" | "trade" | "standoff";
  narration: string;
  a_hp: number;
  b_hp: number;
  a_stamina: number;
  b_stamina: number;
  tags: BeatTag[];
}

const BEAT_MS = 1500;

/**
 * The fight, as a game screen: HUD on top, a stage that replays the latest
 * turn beat by beat. A turn you haven't seen plays by itself; Replay plays it
 * again. With reduced motion it jumps straight to the result.
 */
export function Arena({
  fightId,
  status,
  turn,
  a,
  b,
  aState,
  bState,
  before,
  beats,
  result,
}: {
  fightId: string;
  status: string;
  turn: number;
  a: ArenaFighter;
  b: ArenaFighter;
  aState: ArenaState;
  bState: ArenaState;
  before: { aHp: number; bHp: number; aStamina: number; bStamina: number } | null;
  beats: ArenaBeat[]; // the latest turn, beat order
  result: { winner: "a" | "b" | null; reason: string } | null;
}) {
  const last = beats.length - 1;
  const [frame, setFrame] = useState(last);
  const [playing, setPlaying] = useState(false);
  const timers = useRef<number[]>([]);
  const stageRef = useRef<HTMLDivElement>(null);
  const latestRound = beats.at(-1)?.round ?? 0;
  const seenKey = `uc:seen:${fightId}`;

  const stop = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  const play = useCallback(() => {
    stop();
    if (!beats.length) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    stageRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
    if (reduce) {
      setFrame(beats.length - 1);
      return;
    }
    setPlaying(true);
    setFrame(-1);
    beats.forEach((_, i) => {
      timers.current.push(window.setTimeout(() => setFrame(i), 350 + i * BEAT_MS));
    });
    timers.current.push(window.setTimeout(() => setPlaying(false), 350 + beats.length * BEAT_MS));
  }, [beats]);

  // Auto-play a turn this browser hasn't seen yet.
  useEffect(() => {
    setFrame(beats.length - 1);
    let seen = 0;
    try {
      seen = Number(window.localStorage.getItem(seenKey) ?? 0);
    } catch {}
    if (latestRound > seen) {
      play();
      try {
        window.localStorage.setItem(seenKey, String(latestRound));
      } catch {}
    }
    return stop;
  }, [latestRound, seenKey, play, beats.length]);

  const cur = frame >= 0 ? beats[frame] : null;

  // Sound: each beat as it plays, the bell when it's over.
  const wasPlaying = useRef(false);
  useEffect(() => {
    if (playing && cur) beatSounds(cur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, playing]);
  useEffect(() => {
    if (wasPlaying.current && !playing && result) sfx(result.reason === "knockout" ? "ko" : "bell");
    if (!wasPlaying.current && playing) sfx("bell");
    wasPlaying.current = playing;
  }, [playing, result]);
  const showA = cur
    ? { hp: cur.a_hp, maxHp: aState.maxHp, stamina: cur.a_stamina }
    : before && playing
      ? { hp: before.aHp, maxHp: aState.maxHp, stamina: before.aStamina }
      : aState;
  const showB = cur
    ? { hp: cur.b_hp, maxHp: bState.maxHp, stamina: cur.b_stamina }
    : before && playing
      ? { hp: before.bHp, maxHp: bState.maxHp, stamina: before.bStamina }
      : bState;

  const atEnd = !playing && frame === last;
  const showKo = result && (atEnd || !beats.length);
  const hitter = cur?.exchange === "a" ? "a" : cur?.exchange === "b" ? "b" : null;
  const counterReady = (side: "a" | "b") =>
    Boolean(cur?.tags.some((t) => t.kind === "counter_ready" && t.side === side));

  return (
    <section aria-label="Arena" className="card-game-lg overflow-hidden">
      {/* HUD */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2 border-b-[3px] border-ink p-3 sm:gap-5 sm:p-4">
        <HudSide f={a} side="p1" state={showA} hit={cur?.damage_to_a} frameKey={`${frame}`} />
        <div
          className="flex size-14 flex-col items-center justify-center rounded-full border-[3px] border-ink bg-volt sm:size-16"
          style={{ boxShadow: "3px 3px 0 #000" }}
        >
          {status === "finished" ? (
            <span className="game text-sm">{result?.reason === "knockout" ? "K.O." : "End"}</span>
          ) : status === "pending" ? (
            <span className="game text-lg">VS</span>
          ) : (
            <>
              <span className="text-[0.55rem] font-bold leading-none text-muted">Turn</span>
              <span className="game text-2xl leading-none">{turn}</span>
              <span className="text-[0.55rem] font-bold leading-none text-muted">of {RULES.maxTurns}</span>
            </>
          )}
        </div>
        <HudSide f={b} side="p2" state={showB} hit={cur?.damage_to_b} frameKey={`${frame}`} />
      </div>

      {/* Stage */}
      <div
        ref={stageRef}
        className="relative h-48 overflow-hidden sm:h-64"
        style={{
          backgroundColor: "#fff",
          backgroundImage:
            "radial-gradient(circle at 50% 120%, rgba(255,210,31,0.35), transparent 60%), radial-gradient(circle at 1px 1px, rgba(0,0,0,0.08) 1.2px, transparent 1.4px)",
          backgroundSize: "auto, 14px 14px",
        }}
      >
        <div key={`shake-${frame}`} className={`absolute inset-0 ${cur && (cur.damage_to_a + cur.damage_to_b) >= 18 ? "a-shake" : ""}`}>
          {/* ring floor */}
          <div className="absolute inset-x-6 bottom-6 h-3 rounded-full bg-ink/10" />

          {/* fighters */}
          <Fighter f={a} side="a" frame={frame} hitter={hitter} damage={cur?.damage_to_a ?? 0} counterReady={counterReady("a")} />
          <Fighter f={b} side="b" frame={frame} hitter={hitter} damage={cur?.damage_to_b ?? 0} counterReady={counterReady("b")} />

          {/* clash */}
          {cur ? (
            <div key={`clash-${frame}`} className="absolute left-1/2 top-[38%] flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 sm:gap-3">
              <span className="a-fly-left"><MoveToken move={cur.move_a} size={46} /></span>
              <Burst exchange={cur.exchange} damage={Math.max(cur.damage_to_a, cur.damage_to_b)} />
              <span className="a-fly-right"><MoveToken move={cur.move_b} size={46} /></span>
            </div>
          ) : !beats.length ? (
            <p className="game absolute left-1/2 top-[38%] -translate-x-1/2 -translate-y-1/2 whitespace-nowrap text-center text-2xl sm:text-3xl">
              {status === "pending" ? "Waiting for the bell" : "Turn 1: build your combo"}
            </p>
          ) : null}

          {/* banners */}
          {cur ? <Banners key={`banners-${frame}`} tags={cur.tags} a={a} b={b} /> : null}

          {/* KO */}
          {showKo ? (
            <div className="absolute inset-0 flex items-center justify-center bg-card/60">
              <p
                className="a-ko display-pop text-center text-6xl sm:text-7xl"
                style={{ color: result!.winner === "a" ? "#1a8cff" : result!.winner === "b" ? "#ff3341" : "#000" }}
              >
                {result!.reason === "knockout" ? "K.O.!" : result!.reason === "towel" ? "Towel!" : result!.reason === "forfeit" ? "Forfeit" : result!.winner ? "Decision" : "Draw"}
              </p>
            </div>
          ) : null}
        </div>

        {/* narration + controls */}
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 border-t-2 border-ink/10 bg-card/90 px-3 py-1.5">
          <span className="flex gap-1" aria-hidden>
            {beats.map((x, i) => (
              <span key={x.round} className={`size-2.5 rounded-full border-[1.5px] border-ink ${i <= frame ? "bg-p2" : "bg-card"}`} />
            ))}
          </span>
          <p className="min-w-0 flex-1 truncate text-xs font-bold sm:text-sm" aria-live="polite">
            {cur ? `Beat ${cur.beat}: ${fillNarration(cur.narration, a.name, b.name)}` : beats.length ? "Last turn" : ""}
          </p>
          {beats.length ? (
            <button
              type="button"
              onClick={play}
              disabled={playing}
              className="rounded-lg border-2 border-ink bg-volt px-2 py-0.5 text-xs font-bold disabled:opacity-50"
            >
              {playing ? "Playing…" : "Replay"}
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function HudSide({
  f,
  side,
  state,
  hit,
  frameKey,
}: {
  f: ArenaFighter;
  side: "p1" | "p2";
  state: ArenaState;
  hit?: number;
  frameKey: string;
}) {
  const right = side === "p2";
  return (
    <div key={hit ? `hud-${frameKey}` : "hud"} className={`min-w-0 ${hit ? "land" : ""}`}>
      <div className={`flex items-center gap-2 ${right ? "flex-row-reverse text-right" : ""}`}>
        <span className={f.tag === "Ghost" ? "opacity-60" : ""}>
          <FighterAvatar handle={f.handle} side={side} size={36} />
        </span>
        <div className="min-w-0">
          <p className="game truncate text-sm leading-tight sm:text-lg">
            {f.tag === "Ghost" ? `${f.name}'s ghost` : f.name}
          </p>
          <div className={`flex flex-wrap items-center gap-1 ${right ? "justify-end" : ""}`}>
            <span
              className="game rounded border-[1.5px] border-ink px-1 text-[0.55rem] text-white"
              style={{ background: right ? "#ff3341" : "#1a8cff" }}
            >
              {right ? "P2" : "P1"}
            </span>
            {f.isYou ? <span className="rounded border-[1.5px] border-ink bg-volt px-1 text-[0.55rem] font-bold">You</span> : null}
            {f.tag ? <span className="rounded border-[1.5px] border-ink bg-paper px-1 text-[0.55rem] font-bold">{f.tag}</span> : null}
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
      </div>
    </div>
  );
}

function Fighter({
  f,
  side,
  frame,
  hitter,
  damage,
  counterReady,
}: {
  f: ArenaFighter;
  side: "a" | "b";
  frame: number;
  hitter: "a" | "b" | null;
  damage: number;
  counterReady: boolean;
}) {
  const attacking = hitter === side;
  const hurt = damage > 0;
  const anim = attacking ? (side === "a" ? "a-lunge-right" : "a-lunge-left") : hurt ? "a-recoil" : "";
  return (
    <div
      className={`absolute bottom-9 ${side === "a" ? "left-[4%] sm:left-[8%]" : "right-[4%] sm:right-[8%]"}`}
      style={{ ["--recoil" as string]: side === "a" ? "-14px" : "14px", ["--tilt" as string]: side === "a" ? "-4deg" : "4deg" } as React.CSSProperties}
    >
      <div key={`f-${side}-${frame}`} className={`relative ${anim}`}>
        <span
          className={`block ${side === "a" ? "origin-bottom-left" : "origin-bottom-right"} scale-[0.8] sm:scale-[1.3] ${f.tag === "Ghost" ? "opacity-60" : ""}`}
        >
          <span className={`block ${side === "b" ? "-scale-x-100" : ""}`}>
            <FighterAvatar handle={f.handle} side={side === "a" ? "p1" : "p2"} size={92} />
          </span>
        </span>
        {hurt ? (
          <span
            className="a-float game pointer-events-none absolute left-1/2 top-0 text-3xl"
            style={{ color: "#e8202f", WebkitTextStroke: "1.5px #000" }}
          >
            −{damage}
          </span>
        ) : null}
      </div>
      {counterReady ? (
        <span className="game absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md border-2 border-ink bg-volt px-1.5 text-[0.65rem]">
          Counter ready
        </span>
      ) : null}
    </div>
  );
}

function Burst({ exchange, damage }: { exchange: ArenaBeat["exchange"]; damage: number }) {
  const word = exchange === "trade" ? "Trade!" : exchange === "standoff" ? "Miss" : damage >= 24 ? "Smash!" : damage >= 15 ? "Crack!" : "Hit!";
  const color = exchange === "a" ? "#1a8cff" : exchange === "b" ? "#ff3341" : "#ffd21f";
  return (
    <span
      className="slam game flex h-12 min-w-24 items-center justify-center px-3 text-lg sm:h-14 sm:min-w-28 sm:text-xl"
      style={{
        background: color,
        clipPath: "polygon(8% 12%,30% 18%,40% 0,56% 16%,78% 4%,82% 26%,100% 30%,90% 50%,100% 72%,80% 76%,74% 100%,54% 84%,36% 98%,28% 78%,4% 86%,12% 62%,0 42%,14% 32%)",
        WebkitTextStroke: "1.5px #000",
        color: exchange === "trade" || exchange === "standoff" ? "#000" : "#fff",
      }}
    >
      {word}
    </span>
  );
}

function Banners({ tags, a, b }: { tags: BeatTag[]; a: ArenaFighter; b: ArenaFighter }) {
  const nameOf = (s: "a" | "b") => (s === "a" ? a.name : b.name);
  const combo = tags.find((t) => t.kind === "combo") as Extract<BeatTag, { kind: "combo" }> | undefined;
  const counter = tags.find((t) => t.kind === "counter") as Extract<BeatTag, { kind: "counter" }> | undefined;
  const flow = tags.find((t) => t.kind === "flow") as Extract<BeatTag, { kind: "flow" }> | undefined;
  const main = combo
    ? { text: `${NAMED_COMBOS[combo.combo as NamedCombo].label}!`, sub: nameOf(combo.side), bg: "#7a3ff2", fg: "#fff" }
    : counter
      ? { text: "Counter!", sub: nameOf(counter.side), bg: counter.side === "a" ? "#1a8cff" : "#ff3341", fg: "#fff" }
      : flow
        ? { text: `${flow.streak}-hit combo`, sub: nameOf(flow.side), bg: "#ffd21f", fg: "#000" }
        : null;
  if (!main) return null;
  return (
    <div
      className="a-banner game absolute left-1/2 top-2 z-10 whitespace-nowrap rounded-xl border-[3px] border-ink px-3 py-1 text-center text-base sm:text-xl"
      style={{ background: main.bg, color: main.fg, boxShadow: "3px 3px 0 #000" }}
    >
      {main.text}
      <span className="block text-[0.6rem] leading-none opacity-80">{main.sub}</span>
    </div>
  );
}
