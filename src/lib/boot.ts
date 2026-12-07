/**
 * Per-device settings that must apply before first paint, read by the snippet
 * layout.tsx puts in <head>. Plain module on purpose: a string exported from a
 * "use client" file reaches a server component as a client reference, not as
 * the string, so the snippet never ran.
 */
export const MOTION_KEY = "uc:motion";
export const CONTROLLER_KEY = "uc:controller";

/** Mirrors the motion and fight-controller settings onto <html data-motion data-controller>. */
export const BOOT_SCRIPT =
  `try{var d=document.documentElement.dataset;` +
  `d.motion=localStorage.getItem("${MOTION_KEY}")==="full"?"full":"system";` +
  `d.controller=localStorage.getItem("${CONTROLLER_KEY}")==="grid"?"grid":"dial"}catch(e){}`;
