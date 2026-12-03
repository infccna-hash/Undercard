import type { CSSProperties } from "react";
import type { Action } from "@/lib/game/engine";
import { FighterAvatar, fighterColors } from "@/components/game-ui";

/**
 * A fighter in the ring, alive: hovering above the canvas with a shadow that
 * breathes with them, gloves up, and a pose for every action. Drawn facing
 * right; the right-hand corner is mirrored by the parent.
 *
 * Pure presentation: the pose comes from what the replay says happened.
 * Animations live in globals.css (.rf-*), and all of them stop under
 * prefers-reduced-motion.
 */
export type Pose =
  | "idle"
  | "guard"
  | "tired"
  | "hurt"
  | "hit"
  | "ko"
  | "win"
  | Action;

const SIDE = {
  p1: { kit: "#1a8cff", dark: "#0b5fb8", glove: "#ff3341" },
  p2: { kit: "#ff3341", dark: "#b81d2a", glove: "#1a8cff" },
} as const;

export function RingFighter({
  handle,
  face,
  side,
  pose,
  /** Different fighters breathe out of step with each other. */
  phase = 0,
  ghost = false,
}: {
  handle: string;
  face?: number | null;
  side: "p1" | "p2";
  pose: Pose;
  phase?: number;
  ghost?: boolean;
}) {
  const { skin } = fighterColors(handle, face);
  const c = SIDE[side];
  const style = { ["--rf-phase" as string]: `${-phase}s` } as CSSProperties;
  return (
    <div className={`rf rf-${pose} ${ghost ? "rf-ghost" : ""}`} style={style}>
      <svg viewBox="0 0 100 124" width={76} height={94} aria-hidden overflow="visible">
        {/* the shadow on the canvas, under the hover */}
        <ellipse className="rf-shadow" cx="50" cy="119" rx="24" ry="4.5" fill="#000" opacity="0.22" />

        <g className="rf-body">
          {/* legs */}
          <g className="rf-leg-back">
            <path d="M44 84 L40 104" stroke="#000" strokeWidth="11" strokeLinecap="round" />
            <path d="M44 84 L40 104" stroke={skin} strokeWidth="6" strokeLinecap="round" />
            <path d="M33 106 Q34 101 40 101 L47 102 Q49 107 45 108 L35 108 Q33 108 33 106 Z" fill="#222" stroke="#000" strokeWidth="2" />
          </g>
          <g className="rf-leg-front">
            <path d="M57 84 L63 104" stroke="#000" strokeWidth="11" strokeLinecap="round" />
            <path d="M57 84 L63 104" stroke={skin} strokeWidth="6" strokeLinecap="round" />
            <path d="M58 106 Q58 101 64 101 L71 102 Q73 107 69 108 L60 108 Q58 108 58 106 Z" fill="#222" stroke="#000" strokeWidth="2" />
          </g>

          {/* rear arm, behind the body */}
          <g className="rf-arm-back">
            <path d="M41 54 L52 66 L62 58" fill="none" stroke="#000" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M41 54 L52 66 L62 58" fill="none" stroke={skin} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
            <circle className="rf-glove" cx="64" cy="55" r="9" fill={c.glove} stroke="#000" strokeWidth="2.5" />
            <path d="M60 51 Q64 49 68 52" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
          </g>

          {/* torso and shorts */}
          <path d="M37 50 Q50 44 63 50 L62 76 Q50 79 38 76 Z" fill={skin} stroke="#000" strokeWidth="3" strokeLinejoin="round" />
          <path d="M40 58 Q50 61 60 58" fill="none" stroke="#000" strokeWidth="1.4" opacity="0.35" />
          <path d="M37 74 Q50 78 63 74 L64 88 L52 88 L50 83 L48 88 L36 88 Z" fill={c.kit} stroke="#000" strokeWidth="3" strokeLinejoin="round" />
          <path d="M37 76 Q50 80 63 76" fill="none" stroke={c.dark} strokeWidth="3" />

          {/* head */}
          <g className="rf-head">
            <svg x="24" y="0" width="52" height="52" viewBox="0 0 64 64" overflow="visible">
              <FighterAvatar handle={handle} face={face} bare size={64} />
            </svg>
          </g>

          {/* lead arm, in front */}
          <g className="rf-arm-front">
            <path d="M60 54 L70 64 L78 54" fill="none" stroke="#000" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M60 54 L70 64 L78 54" fill="none" stroke={skin} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
            <circle className="rf-glove" cx="80" cy="51" r="9.5" fill={c.glove} stroke="#000" strokeWidth="2.5" />
            <path d="M76 47 Q80 45 84 48" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
          </g>

          {/* a surge: the air around them crackles */}
          {pose === "surge" ? <circle className="rf-aura" cx="50" cy="62" r="44" fill="none" stroke="#ffd21f" strokeWidth="4" /> : null}
        </g>
      </svg>
    </div>
  );
}

/** Which pose a fighter strikes on this beat of the replay (or standing between beats). */
export function poseFor(opts: {
  acting: boolean;
  action?: Action | null;
  hit: boolean;
  knockedOut: boolean;
  won: boolean;
  guard: boolean;
  stamina: number;
  hpShare: number;
}): Pose {
  if (opts.knockedOut) return "ko";
  if (opts.won) return "win";
  if (opts.hit) return "hit";
  if (opts.acting && opts.action) return opts.action;
  if (opts.guard) return "guard";
  if (opts.hpShare <= 0.2) return "hurt";
  if (opts.stamina <= 2) return "tired";
  return "idle";
}
