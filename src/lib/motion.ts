"use client";

/**
 * Motion on this device. "system" follows the device's reduce-motion setting
 * (Windows "Animation effects", macOS "Reduce motion", battery savers); "full"
 * animates anyway, for players whose laptop turned motion off without asking.
 * Stored per browser and mirrored on <html data-motion>, which the CSS reads,
 * set before first paint by the snippet in layout.tsx.
 */
export type Motion = "system" | "full";
import { MOTION_KEY as KEY } from "@/lib/boot";

export function getMotion(): Motion {
  try {
    return window.localStorage.getItem(KEY) === "full" ? "full" : "system";
  } catch {
    return "system";
  }
}

export function setMotion(m: Motion) {
  try {
    window.localStorage.setItem(KEY, m);
  } catch {}
  document.documentElement.dataset.motion = m;
}

/** True when animations should be skipped: the device asks for it and the player hasn't overridden it. */
export function reducedMotion(): boolean {
  return getMotion() !== "full" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
