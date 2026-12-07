"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { sfx } from "@/lib/audio/sound";
import { reducedMotion } from "@/lib/motion";
import { MOVE_COLOR } from "@/components/game-ui";
import type { Action } from "@/lib/game/engine";
import { useT } from "@/lib/i18n/client";

/** One move on the dial, already worked out from where you stand. */
export interface DialMove {
  action: Action;
  label: string;
  cost: number;
  /** Why it can't be done from here (already translated), or null. */
  why: string | null;
  /** What it would do, short (already translated). */
  effect: string;
}

export interface DialTrap {
  /** Trap moves you can set it on. */
  options: readonly Action[];
  value: string;
  set: (a: string) => void;
}

interface Props {
  moves: DialMove[];
  onPick: (a: Action) => void;
  /** Nothing more fits this turn: the centre becomes the commit button. */
  full: boolean;
  /** Something is planned, so the centre can commit when full. */
  ready: boolean;
  /** Offer the trap (null: not this fight, or already used). */
  trap: DialTrap | null;
  labelOf: (a: Action) => string;
  /** The moves planned so far (surge left out), and how many fit this turn. */
  queue: Action[];
  slots: number;
}

const C = 160; // the dial's centre in its 320×320 drawing
const OUTER = 146;
const INNER = 78;
const DARK_TEXT: Partial<Record<Action, true>> = { grapple: true, throw: true };

function pol(r: number, deg: number): [number, number] {
  const t = ((deg - 90) * Math.PI) / 180;
  return [C + r * Math.cos(t), C + r * Math.sin(t)];
}

function arc(a0: number, a1: number): string {
  const f = (n: number) => n.toFixed(1);
  const [x1, y1] = pol(OUTER, a0);
  const [x2, y2] = pol(OUTER, a1);
  const [x3, y3] = pol(INNER, a1);
  const [x4, y4] = pol(INNER, a0);
  return `M${f(x1)} ${f(y1)} A${OUTER} ${OUTER} 0 0 1 ${f(x2)} ${f(y2)} L${f(x3)} ${f(y3)} A${INNER} ${INNER} 0 0 0 ${f(x4)} ${f(y4)} Z`;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

/**
 * The move dial: spin the ring to bring a move under the notch, tap the centre
 * to add it. Drag it round with a finger or mouse, tap a move to spin straight
 * to it, or use the mouse wheel and arrow keys. Every notch clicks (and buzzes
 * on phones). Moves you can't do from here still come round, so the centre can
 * say why.
 */
export function MoveDial({ moves, onPick, full, ready, trap, labelOf, queue, slots }: Props) {
  const t = useT();
  const { pending } = useFormStatus();
  const [rot, setRotState] = useState(0);
  const [bump, setBump] = useState(false);
  const [trapMode, setTrapModeState] = useState(false);
  // A trap is set on a move THEY might make, so in trap mode the ring holds the
  // trap options (their signature included), not your own moves.
  const ring: DialMove[] = trapMode && trap ? trap.options.map((a) => ({ action: a, label: labelOf(a), cost: 0, why: null, effect: "" })) : moves;
  const n = ring.length;
  const step = 360 / n;
  const rotRef = useRef(0);
  const raf = useRef(0);
  const bumpTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const drag = useRef<{ last: number; moved: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const wheelAcc = useRef(0);

  const selOf = (r: number) => mod(Math.round(-r / step), n);
  const sel = selOf(rot);
  const cur = ring[sel];

  const tick = () => {
    sfx("tick");
    try {
      navigator.vibrate?.(6);
    } catch {}
    setBump(true);
    clearTimeout(bumpTimer.current);
    bumpTimer.current = setTimeout(() => setBump(false), 70);
  };

  const setRot = (r: number) => {
    if (selOf(r) !== selOf(rotRef.current)) tick();
    rotRef.current = r;
    setRotState(r);
  };

  const tween = (to: number) => {
    cancelAnimationFrame(raf.current);
    const from = rotRef.current;
    const t0 = performance.now();
    const dur = reducedMotion() ? 1 : 160;
    const frame = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      setRot(from + (to - from) * (1 - (1 - k) ** 3));
      if (k < 1) raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
  };

  const spin = (d: number) => tween(Math.round(rotRef.current / step) * step - d * step);

  // Mouse wheel spins the dial without scrolling the page (React's wheel listener is passive).
  const spinRef = useRef(spin);
  spinRef.current = spin;
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      wheelAcc.current += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(wheelAcc.current) >= 40) {
        spinRef.current(wheelAcc.current > 0 ? 1 : -1);
        wheelAcc.current = 0;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  useEffect(() => () => { cancelAnimationFrame(raf.current); clearTimeout(bumpTimer.current); }, []);

  // The ring changes size between modes: start each mode on its first move.
  const setTrapMode = (on: boolean) => {
    cancelAnimationFrame(raf.current);
    rotRef.current = 0;
    setRotState(0);
    setTrapModeState(on);
  };
  // A used trap, or a trap no longer offered, ends trap mode.
  useEffect(() => {
    if (!trap) setTrapModeState(false);
  }, [trap]);

  const angleOf = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - (r.left + r.width / 2);
    const y = e.clientY - (r.top + r.height / 2);
    return { deg: (Math.atan2(y, x) * 180) / Math.PI, dist: (Math.hypot(x, y) / r.width) * 320 };
  };

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = angleOf(e);
    if (p.dist < INNER - 4) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    cancelAnimationFrame(raf.current);
    drag.current = { last: p.deg, moved: 0 };
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const p = angleOf(e);
    let da = p.deg - d.last;
    if (da > 180) da -= 360;
    if (da < -180) da += 360;
    d.last = p.deg;
    d.moved += Math.abs(da);
    setRot(rotRef.current + da);
  };
  const onUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (d.moved < 4) {
      // A tap on a move: spin the short way round to it.
      const local = mod(angleOf(e).deg + 90 - rotRef.current, 360);
      let diff = mod(mod(Math.round(local / step), n) - selOf(rotRef.current), n);
      if (diff > n / 2) diff -= n;
      spin(diff);
      return;
    }
    tween(Math.round(rotRef.current / step) * step);
  };

  const trapOk = trapMode && !!trap;
  const commit = !trapMode && full && ready;

  const press = () => {
    if (trapMode) {
      if (!trapOk) return;
      trap!.set(cur.action);
      setTrapMode(false);
      return;
    }
    if (!cur.why && !full) onPick(cur.action);
  };

  const onKey = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      spin(1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      spin(-1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (commit) {
        if (!pending) e.currentTarget.closest("form")?.requestSubmit();
      } else press();
    }
  };

  // The centre: lock in, set the trap, add the move, or say why not.
  const centre = trapMode
    ? { top: t("dial.trapSet"), main: cur.label, sub: "", bg: "var(--color-p2)", ink: "#000", on: trapOk }
    : commit
      ? { top: t("dial.full"), main: pending ? t("plan.moving") : t("plan.commit"), sub: "", bg: "var(--color-volt)", ink: "#000", on: !pending }
      : cur.why || full
        ? { top: cur.label, main: t("dial.no"), sub: full ? t("why.turn_over") : cur.why!, bg: "var(--color-card)", ink: "#000", on: false }
        : {
            top: `${cur.label} · ${cur.action === "surge" ? t("dial.free") : `${cur.cost}⚡`}`,
            main: t("dial.ok"),
            sub: cur.effect,
            bg: cur.action === "advance" || cur.action === "retreat" ? "var(--color-card)" : MOVE_COLOR[cur.action],
            ink: DARK_TEXT[cur.action] ? "#fff" : "#000",
            on: true,
          };

  // The trap lives in the top row, beside the slots: the sticky commit bar on a
  // phone can't cover it there.
  const trapButton = trap ? (
    trap.value && !trapMode ? (
      <button type="button" onClick={() => trap.set("")} className="h-9 shrink-0 rounded-lg border-2 border-ink bg-p2-soft px-2 text-xs font-bold" aria-label={t("dial.trapClear")}>
        {t("dial.trapOn", { move: labelOf(trap.value as Action) })} ✕
      </button>
    ) : (
      <button
        type="button"
        onClick={() => setTrapMode(!trapMode)}
        aria-pressed={trapMode}
        className={`h-9 shrink-0 rounded-lg border-2 border-ink px-2.5 text-xs font-bold ${trapMode ? "bg-p2" : "bg-card"}`}
        style={trapMode ? undefined : { boxShadow: "2px 2px 0 #000" }}
      >
        {trapMode ? t("dial.trapCancel") : t("dial.trap")}
      </button>
    )
  ) : null;

  return (
    <div className="flex flex-col items-center gap-2 px-2 pb-2 pt-2 sm:px-3">
      <div className="flex w-full max-w-md items-center gap-1.5">
        {trapMode ? (
          <p className="min-w-0 flex-1 text-xs font-semibold leading-snug">{t("dial.trapHint")}</p>
        ) : (
      <ol className="flex min-w-0 flex-1 gap-1.5" aria-label={t("plan.count", { n: queue.length, max: slots })}>
        {Array.from({ length: Math.max(slots, queue.length) }, (_, i) => {
          const a = queue[i];
          return (
            <li
              key={i}
              className={`flex h-9 min-w-0 flex-1 items-center gap-1.5 rounded-lg border-[2.5px] border-ink px-2 ${a ? "" : "border-dashed"}`}
              style={a ? { background: a === "advance" || a === "retreat" ? "var(--color-card)" : MOVE_COLOR[a], boxShadow: "2px 2px 0 #000", color: DARK_TEXT[a] ? "#fff" : "#000" } : undefined}
            >
              <span className="game flex size-4 shrink-0 items-center justify-center rounded border-2 border-ink bg-volt text-[0.6rem] text-ink">{i + 1}</span>
              <span className={`game truncate text-[0.68rem] ${a ? "" : "text-muted"}`}>{a ? labelOf(a) : t("dial.empty")}</span>
            </li>
          );
        })}
      </ol>
        )}
        {trapButton}
      </div>
      {/* Small enough that the slots, the dial and the commit bar fit one phone screen. */}
      <div className="relative aspect-square w-full max-w-[min(280px,34svh)] sm:max-w-[280px]">
        <svg
          ref={svgRef}
          viewBox="0 0 320 320"
          className="block size-full cursor-grab touch-none select-none rounded-full focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-p1 active:cursor-grabbing"
          tabIndex={0}
          role="slider"
          aria-label={t("dial.label")}
          aria-valuemin={1}
          aria-valuemax={n}
          aria-valuenow={sel + 1}
          aria-valuetext={`${cur.label}: ${cur.why ?? cur.effect}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => {
            drag.current = null;
            tween(Math.round(rotRef.current / step) * step);
          }}
          onKeyDown={onKey}
        >
          <title>{t("dial.hint")}</title>
          <circle cx={C + 4} cy={C + 5} r={152} fill="#000" />
          <circle cx={C} cy={C} r={152} fill={trapMode ? "var(--color-p2)" : "var(--color-card)"} stroke="#000" strokeWidth={3} />
          <g transform={`rotate(${rot.toFixed(2)} ${C} ${C})`}>
            {ring.map((m, i) => {
              const a = i * step;
              const [lx, ly] = pol(112, a);
              const live = trapMode || (!m.why && !full);
              const fill = trapMode ? "var(--color-p2-soft)" : live ? MOVE_COLOR[m.action] : "var(--color-line)";
              const ink = live && !trapMode && DARK_TEXT[m.action] ? "#fff" : "#000";
              const fs = Math.min(11, 66 / Math.max(1, m.label.length * 0.68));
              return (
                <g key={`${trapMode ? "trap" : "move"}-${m.action}`}>
                  <path d={arc(a - step / 2 + 1, a + step / 2 - 1)} fill={fill} stroke="#000" strokeWidth={i === sel ? 4 : 2.5} strokeLinejoin="round" />
                  <g transform={`rotate(${(-rot).toFixed(2)} ${lx.toFixed(1)} ${ly.toFixed(1)})`} opacity={live ? 1 : 0.5} aria-hidden>
                    <text x={lx} y={trapMode ? ly + 3 : ly - 2} textAnchor="middle" fontSize={fs} fill={ink} style={{ fontFamily: "var(--font-game)" }}>
                      {m.label}
                    </text>
                    {trapMode ? null : (
                      <text x={lx} y={ly + 12} textAnchor="middle" fontSize={11} fontWeight={800} fill={ink}>
                        {m.action === "surge" ? t("dial.free") : `${m.cost}⚡`}
                      </text>
                    )}
                  </g>
                </g>
              );
            })}
          </g>
          <path d="M146 2 L174 2 L160 24 Z" transform={bump ? "translate(0 4)" : undefined} fill="var(--color-volt)" stroke="#000" strokeWidth={3} strokeLinejoin="round" />
        </svg>
        <button
          type={commit ? "submit" : "button"}
          onClick={commit ? undefined : press}
          aria-disabled={!centre.on}
          aria-label={[centre.top, centre.main, centre.sub].filter(Boolean).join(". ")}
          className="absolute left-[27.5%] top-[27.5%] flex size-[45%] flex-col items-center justify-center gap-0.5 rounded-full border-[3px] border-ink p-2 text-center transition-transform active:scale-95"
          style={{ background: centre.bg, color: centre.ink, boxShadow: centre.on ? "3px 3px 0 #000" : "none" }}
        >
          <span className="game max-w-full truncate text-[0.62rem] leading-tight opacity-80">{centre.top}</span>
          <span className="game text-lg leading-none sm:text-xl">{centre.main}</span>
          {centre.sub ? <span className="line-clamp-2 max-w-[90%] text-[0.7rem] font-extrabold leading-tight">{centre.sub}</span> : null}
        </button>
      </div>

    </div>
  );
}
