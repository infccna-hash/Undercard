"use client";

/**
 * How you pick moves in a fight on this device: the spinning dial (default)
 * or the old button grid. Stored per browser, like the motion setting, and
 * mirrored on <html data-controller> (set before first paint, see boot.ts): the
 * fight page renders both and CSS shows one, so the grid never flashes the dial.
 */
import { CONTROLLER_KEY as KEY } from "@/lib/boot";

export type Controller = "dial" | "grid";

export function getController(): Controller {
  try {
    return window.localStorage.getItem(KEY) === "grid" ? "grid" : "dial";
  } catch {
    return "dial";
  }
}

export function setController(c: Controller) {
  try {
    window.localStorage.setItem(KEY, c);
  } catch {}
  document.documentElement.dataset.controller = c;
}

