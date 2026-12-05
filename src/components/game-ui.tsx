import type { Move } from "@/lib/game/engine";

/* ------------------------------------------------------------------ */
/* Fighter portraits: an original face generated from the handle.      */
/* Same handle, same face, everywhere in the app.                      */
/* ------------------------------------------------------------------ */

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const SKIN = ["#f6d2b8", "#eab68d", "#c98b5e", "#9c6642", "#704629", "#f3c6a0"];
const BAND = ["#ff3341", "#1a8cff", "#ffd21f", "#7a3ff2", "#12a150", "#111111"];
const HAIR = ["#1b1b1b", "#6b3e1f", "#d9a441", "#b3261e", "#2a4bd7", "#f2f2f2"];

/** The colours a fighter's face is drawn in, so a body can match it. */
export function fighterColors(handle: string, face?: number | null) {
  const h = hash(face ? `${handle}:${face}` : handle);
  return { skin: SKIN[h % SKIN.length], band: BAND[(h >>> 3) % BAND.length] };
}

export function FighterAvatar({
  handle,
  size = 56,
  side,
  className = "",
  scars,
  legend = false,
  face,
  bare = false,
}: {
  handle: string;
  /** Just the head: no card behind it (for the full-body fighter in the ring). */
  bare?: boolean;
  /** The face the fighter picked (0 = the one their handle gave them). */
  face?: number | null;
  size?: number;
  side?: "p1" | "p2";
  className?: string;
  /** Real scar count. When given, the marks on the face are earned, not random. */
  scars?: number;
  legend?: boolean;
}) {
  const h = hash(face ? `${handle}:${face}` : handle);
  const pick = <T,>(xs: T[], shift: number) => xs[(h >>> shift) % xs.length];
  const skin = pick(SKIN, 0);
  const band = pick(BAND, 3);
  const hairColor = pick(HAIR, 6);
  const hair = (h >>> 9) % 4; // 0 bald, 1 spikes, 2 mohawk, 3 flat top
  const eyes = (h >>> 12) % 3; // 0 dots, 1 angry, 2 visor
  const mouth = (h >>> 14) % 3; // 0 line, 1 grin, 2 gritted
  const mark = scars === undefined ? (h >>> 16) % 3 : 0; // 0 none, 1 scar, 2 bandage
  const earned = scars ?? 0;
  const bg = side === "p1" ? "#d6ebff" : side === "p2" ? "#ffe0e3" : "#fff4c2";
  const ring = side === "p1" ? "#1a8cff" : side === "p2" ? "#ff3341" : "#ffd21f";

  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden
      className={`shrink-0 ${className}`}
    >
      {bare ? null : (
        <>
          <rect x="2" y="2" width="60" height="60" rx="14" fill={bg} stroke={legend ? "#c99700" : "#000"} strokeWidth={legend ? 4 : 3} />
          <path d="M2 46 L62 30 L62 50 Q62 62 50 62 L14 62 Q2 62 2 50 Z" fill={ring} opacity="0.35" />
        </>
      )}
      {/* hair behind head */}
      {hair === 1 ? (
        <path d="M15 28 L18 12 L24 20 L30 8 L35 19 L42 9 L45 21 L50 14 L49 28 Z" fill={hairColor} stroke="#000" strokeWidth="2.5" strokeLinejoin="round" />
      ) : hair === 2 ? (
        <path d="M27 26 L29 6 L35 6 L37 26 Z" fill={hairColor} stroke="#000" strokeWidth="2.5" strokeLinejoin="round" />
      ) : hair === 3 ? (
        <rect x="16" y="10" width="32" height="14" rx="3" fill={hairColor} stroke="#000" strokeWidth="2.5" />
      ) : null}
      {/* head */}
      <rect x="15" y="17" width="34" height="38" rx="15" fill={skin} stroke="#000" strokeWidth="3" />
      {/* headband with tails */}
      <path d="M15 27 L49 27 L49 33 L15 33 Z" fill={band} stroke="#000" strokeWidth="2.5" />
      <path d="M48 30 L58 26 L56 34 Z" fill={band} stroke="#000" strokeWidth="2" strokeLinejoin="round" />
      {/* eyes */}
      {eyes === 0 ? (
        <>
          <circle cx="25" cy="39" r="2.6" fill="#000" />
          <circle cx="39" cy="39" r="2.6" fill="#000" />
        </>
      ) : eyes === 1 ? (
        <>
          <path d="M21 36 L29 39 L21 41 Z" fill="#000" />
          <path d="M43 36 L35 39 L43 41 Z" fill="#000" />
        </>
      ) : (
        <rect x="19" y="36" width="26" height="6" rx="3" fill="#111" stroke="#000" strokeWidth="1.5" />
      )}
      {/* mouth */}
      {mouth === 0 ? (
        <path d="M27 49 L37 49" stroke="#000" strokeWidth="2.5" strokeLinecap="round" />
      ) : mouth === 1 ? (
        <path d="M26 47 Q32 53 38 47" fill="none" stroke="#000" strokeWidth="2.5" strokeLinecap="round" />
      ) : (
        <>
          <rect x="25" y="46" width="14" height="5" rx="1.5" fill="#fff" stroke="#000" strokeWidth="2" />
          <path d="M30 46 V51 M34 46 V51" stroke="#000" strokeWidth="1.5" />
        </>
      )}
      {/* battle marks */}
      {mark === 1 ? <path d="M40 43 L45 50 M41 48 L44 45" stroke="#b3261e" strokeWidth="2" strokeLinecap="round" /> : null}
      {/* earned marks: one more for every scar milestone */}
      {earned >= 1 ? <path d="M40 43 L45 50 M41 48 L44 45" stroke="#b3261e" strokeWidth="2" strokeLinecap="round" /> : null}
      {earned >= 2 ? (
        <g transform="rotate(-25 22 46)">
          <rect x="17" y="43" width="11" height="5" rx="1" fill="#fff" stroke="#000" strokeWidth="1.5" />
          <path d="M21 43 V48 M24 43 V48" stroke="#000" strokeWidth="1" />
        </g>
      ) : null}
      {earned >= 4 ? <path d="M20 33 L29 44" stroke="#b3261e" strokeWidth="2.2" strokeLinecap="round" /> : null}
      {earned >= 6 ? <path d="M36 20 L42 25 M38 19 L39 24" stroke="#b3261e" strokeWidth="1.8" strokeLinecap="round" /> : null}
      {legend ? <path d="M24 9 L28 14 L32 7 L36 14 L40 9 L39 16 L25 16 Z" fill="#ffd21f" stroke="#000" strokeWidth="1.8" strokeLinejoin="round" /> : null}
      {mark === 2 ? (
        <g transform="rotate(-25 22 46)">
          <rect x="17" y="43" width="11" height="5" rx="1" fill="#fff" stroke="#000" strokeWidth="1.5" />
          <path d="M21 43 V48 M24 43 V48" stroke="#000" strokeWidth="1" />
        </g>
      ) : null}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Rank tiers: display only, derived from respect.                     */
/* ------------------------------------------------------------------ */

export const TIERS = [
  { name: "Rookie", min: -Infinity, color: "#c9d3e3", text: "#000" },
  { name: "Brawler", min: 950, color: "#12a150", text: "#fff" },
  { name: "Scrapper", min: 1050, color: "#1a8cff", text: "#fff" },
  { name: "Contender", min: 1150, color: "#7a3ff2", text: "#fff" },
  { name: "Headliner", min: 1300, color: "#ff3341", text: "#fff" },
  { name: "Champion", min: 1500, color: "#ffd21f", text: "#000" },
] as const;

export function tierFor(respect: number) {
  let i = 0;
  for (let k = 0; k < TIERS.length; k++) if (respect >= TIERS[k].min) i = k;
  const tier = TIERS[i];
  const next = TIERS[i + 1];
  const floor = Number.isFinite(tier.min) ? tier.min : 850;
  const progress = next ? Math.max(0, Math.min(1, (respect - floor) / (next.min - floor))) : 1;
  return { tier, next, progress, level: i + 1 };
}

export function RankBadge({ respect, size = "md" }: { respect: number; size?: "sm" | "md" }) {
  const { tier } = tierFor(respect);
  return (
    <span
      className={`game inline-flex items-center gap-1.5 rounded-lg border-[2.5px] border-ink ${
        size === "sm" ? "px-1.5 py-0 text-[0.65rem]" : "px-2.5 py-0.5 text-xs"
      }`}
      style={{ background: tier.color, color: tier.text, boxShadow: "2px 2px 0 #000" }}
    >
      <svg viewBox="0 0 12 12" width={size === "sm" ? 9 : 11} height={size === "sm" ? 9 : 11} aria-hidden>
        <path d="M6 0.8 L7.6 4.2 L11.2 4.6 L8.5 7 L9.3 10.6 L6 8.8 L2.7 10.6 L3.5 7 L0.8 4.6 L4.4 4.2 Z" fill="currentColor" />
      </svg>
      {tier.name}
    </span>
  );
}

export function RankProgress({ respect }: { respect: number }) {
  const { next, progress } = tierFor(respect);
  if (!next) return <p className="text-sm font-bold">Top tier reached</p>;
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs font-bold">
        <span>Next: {next.name}</span>
        <span className="tabular-nums text-muted">{next.min - respect} respect to go</span>
      </div>
      <div className="mt-1 h-3.5 overflow-hidden rounded-full border-[2.5px] border-ink bg-card">
        <div className="h-full" style={{ width: `${progress * 100}%`, background: next.color }} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Move icons and colours                                              */
/* ------------------------------------------------------------------ */

export const MOVE_COLOR: Record<Move, string> = {
  strike: "#1a8cff",
  heavy: "#ff3341",
  block: "#12a150",
  grapple: "#7a3ff2",
  feint: "#ffb800",
  shove: "#ff7a1a",
  advance: "#e9eef7",
  retreat: "#e9eef7",
  rest: "#bfe9ff",
  long_jab: "#4fb3ff",
  throw: "#a274ff",
  parry: "#2fd07a",
  charge: "#ff5a36",
  surge: "#ffd21f",
  stab: "#c0c7d4",
  swing: "#b07a45",
  sand: "#e3c27a",
};

export function MoveIcon({ move, size = 28, className = "" }: { move: Move | "stumble" | "wait"; size?: number; className?: string }) {
  const s = { stroke: "#000", strokeWidth: 2.2, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden className={className}>
      {move === "strike" ? (
        // fist
        <g {...s} fill="#fff">
          <rect x="7" y="10" width="17" height="15" rx="4" />
          <path d="M7 14 H24 M12 10 V14 M17 10 V14" fill="none" />
          <path d="M5 16 Q4 22 9 23" fill="#fff" />
          <path d="M24 13 L28 11 M24 18 L29 18 M24 23 L28 25" stroke="#000" />
        </g>
      ) : move === "heavy" ? (
        // impact burst
        <path
          d="M16 2 L19 11 L28 7 L23 15 L31 19 L21 20 L22 30 L16 23 L9 30 L11 20 L1 19 L9 15 L4 7 L13 11 Z"
          fill="#ffd21f"
          {...s}
        />
      ) : move === "block" ? (
        // shield
        <g {...s}>
          <path d="M16 3 L27 7 V15 Q27 25 16 30 Q5 25 5 15 V7 Z" fill="#fff" />
          <path d="M16 7 V26 M9 15 H23" fill="none" />
        </g>
      ) : move === "grapple" ? (
        // linked rings: a clinch
        <g {...s} fill="none">
          <circle cx="12" cy="16" r="7" strokeWidth="3.2" stroke="#000" />
          <circle cx="20" cy="16" r="7" strokeWidth="3.2" stroke="#000" />
          <circle cx="12" cy="16" r="7" strokeWidth="1.4" stroke="#fff" />
          <circle cx="20" cy="16" r="7" strokeWidth="1.4" stroke="#fff" />
        </g>
      ) : move === "feint" ? (
        // swerve arrow
        <g {...s}>
          <path d="M5 24 Q5 10 16 10 Q24 10 24 16" fill="none" strokeWidth="3.6" />
          <path d="M5 24 Q5 10 16 10 Q24 10 24 16" fill="none" stroke="#fff" strokeWidth="1.4" />
          <path d="M19 15 L24 22 L29 15 Z" fill="#fff" />
        </g>
      ) : move === "advance" || move === "retreat" ? (
        // footstep arrow
        <g {...s} transform={move === "retreat" ? "translate(32 0) scale(-1 1)" : undefined}>
          <path d="M4 16 H22" fill="none" strokeWidth="3.6" />
          <path d="M4 16 H22" fill="none" stroke="#fff" strokeWidth="1.4" />
          <path d="M19 8 L29 16 L19 24 Z" fill="#fff" />
        </g>
      ) : move === "shove" ? (
        // two open palms
        <g {...s} fill="#fff">
          <rect x="6" y="6" width="9" height="20" rx="4" />
          <rect x="17" y="6" width="9" height="20" rx="4" />
          <path d="M2 11 L5 11 M2 16 L5 16 M2 21 L5 21" fill="none" />
        </g>
      ) : move === "rest" ? (
        // breath
        <g {...s} fill="none">
          <path d="M4 12 H20 Q26 12 26 7 Q26 3 22 3" strokeWidth="3.4" />
          <path d="M4 12 H20 Q26 12 26 7 Q26 3 22 3" stroke="#fff" strokeWidth="1.3" />
          <path d="M4 20 H24 Q29 20 29 25 Q29 29 25 29" strokeWidth="3.4" />
          <path d="M4 20 H24 Q29 20 29 25 Q29 29 25 29" stroke="#fff" strokeWidth="1.3" />
        </g>
      ) : move === "wait" ? (
        <g {...s} fill="#fff"><circle cx="16" cy="16" r="3" /></g>
      ) : (
        // stumble: dizzy stars
        <g {...s} fill="#fff">
          <path d="M9 6 L10.5 10 L14.5 10.5 L11.5 13 L12.5 17 L9 15 L5.5 17 L6.5 13 L3.5 10.5 L7.5 10 Z" />
          <path d="M22 14 L23.5 18 L27.5 18.5 L24.5 21 L25.5 25 L22 23 L18.5 25 L19.5 21 L16.5 18.5 L20.5 18 Z" />
        </g>
      )}
    </svg>
  );
}

export function MoveToken({ move, size = 40 }: { move: Move | "stumble" | "wait"; size?: number }) {
  const bg = move === "stumble" || move === "wait" ? "#c9d3e3" : MOVE_COLOR[move];
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-xl border-[2.5px] border-ink"
      style={{ width: size, height: size, background: bg, boxShadow: "2px 2px 0 #000" }}
    >
      <MoveIcon move={move} size={size * 0.68} />
    </span>
  );
}

/** Lightning bolt for stamina / cost. */
export function Bolt({ size = 12, filled = true }: { size?: number; filled?: boolean }) {
  return (
    <svg viewBox="0 0 12 16" width={size} height={size * 1.33} aria-hidden>
      <path
        d="M7.5 0.8 L1 9 H5.5 L4.2 15.2 L11 6.6 H6.4 Z"
        fill={filled ? "#ffb800" : "#fff"}
        stroke="#000"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}
