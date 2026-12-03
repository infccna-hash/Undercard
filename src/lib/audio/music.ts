"use client";

/**
 * The club's theme is one track: "What is Fight Club" (The Dust Brothers),
 * looped from /public/music/undercard-theme.mp3 at low volume.
 *
 * There is deliberately nothing else: no synthesised stand-in, no second
 * playlist, no fallback. If the file cannot be fetched or the browser refuses
 * playback, the music simply stays off.
 */

const TRACK_URL = "/music/undercard-theme.mp3";
const TRACK_VOLUME = 0.28;

let track: HTMLAudioElement | null = null;
let running = false;

function trackEl(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  if (!track) {
    const el = new Audio(TRACK_URL);
    el.loop = true;
    el.volume = TRACK_VOLUME;
    el.preload = "auto";
    el.addEventListener("error", () => {
      running = false;
    });
    track = el;
  }
  return track;
}

export const isMusicPlaying = () => running;

export function startMusic() {
  if (running) return;
  const el = trackEl();
  if (!el) return;
  running = true;
  el.play().catch(() => {
    running = false;
  });
}

export function stopMusic() {
  running = false;
  if (track) track.pause();
}
