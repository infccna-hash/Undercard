"use client";

/**
 * How you pick moves in a fight on this device: the spinning dial (default)
 * or the old button grid. Stored per browser, like the motion setting.
 */
export type Controller = "dial" | "grid";
const KEY = "uc:controller";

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
}
