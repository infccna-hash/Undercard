"use client";

import { audio, distortion, getSettings, noiseHit, tone, unlock } from "./sound";

/**
 * "Down the Stairs": Undercard's theme. An original big-beat loop written for
 * the game and synthesised live: a broken breakbeat, a distorted bass riff in
 * E minor, offbeat stabs and a riser every eight bars. 122 BPM.
 *
 * A lookahead scheduler (the standard Web Audio pattern) queues notes a little
 * ahead of time so the groove stays tight even when the page is busy.
 */

const BPM = 122;
const STEP = 60 / BPM / 4; // sixteenth notes
const LOOKAHEAD = 0.12;

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);

// Drums, 16 steps per bar. x = hit.
const KICK = "x.....x...x....." as const;
const KICK_B = "x.....x...x..x.." as const;
const SNARE = "....x.......x..." as const;
const GHOST = ".......x.......x" as const;
const HATS = "x.x.x.x.x.x.x.x." as const;
const OPEN = "..............x." as const;
const FILL = "....x.......xxxx" as const;

// Bass riff: [step, midi note, length in steps], one entry list per bar of the 8-bar phrase.
const E = 40, G = 43, D = 38, B1 = 35, A1 = 33, C2 = 36, Fs = 42;
const RIFF: [number, number, number][][] = [
  [[0, E, 2], [3, E, 1], [6, G, 2], [8, E, 1], [10, D, 1], [11, E, 2], [14, B1, 2]],
  [[0, E, 2], [3, E, 1], [6, G, 2], [8, E, 1], [10, D, 2], [13, B1, 1], [14, D, 2]],
  [[0, E, 2], [3, E, 1], [6, G, 2], [8, E, 1], [10, D, 1], [11, E, 2], [14, A1, 2]],
  [[0, E, 2], [3, E, 1], [6, G, 2], [8, Fs, 1], [10, G, 2], [12, Fs, 1], [14, D, 2]],
  [[0, A1, 2], [3, A1, 1], [6, C2, 2], [8, A1, 1], [10, G - 12, 1], [11, A1, 2], [14, E - 12, 2]],
  [[0, A1, 2], [3, A1, 1], [6, C2, 2], [8, A1, 1], [10, B1, 2], [13, C2, 1], [14, D, 2]],
  [[0, C2, 2], [3, C2, 1], [6, D, 2], [8, C2, 1], [10, B1, 1], [11, C2, 2], [14, D, 2]],
  [[0, B1, 2], [2, B1, 1], [4, B1, 1], [6, D, 2], [8, Fs - 12, 2], [10, B1, 2], [12, D, 1], [13, Fs, 1], [14, B1, 2]],
];
// Offbeat stab chords (bar index -> notes)
const STABS: Record<number, number[]> = { 1: [64, 67, 71], 3: [62, 66, 69], 5: [64, 69, 72], 7: [62, 66, 71] };
// A short hook over the second half of the phrase: [bar, step, note, length]
const HOOK: [number, number, number, number][] = [
  [4, 0, 71, 3], [4, 3, 74, 3], [4, 6, 76, 4], [4, 12, 74, 2], [4, 14, 71, 2],
  [5, 0, 69, 3], [5, 3, 71, 3], [5, 6, 72, 6],
  [6, 0, 71, 3], [6, 3, 74, 3], [6, 6, 76, 4], [6, 12, 79, 2], [6, 14, 78, 2],
  [7, 0, 76, 4], [7, 6, 74, 2], [7, 8, 71, 8],
];

let timer: number | null = null;
let nextTime = 0;
let step = 0; // absolute sixteenth count since start
let running = false;

export const isMusicPlaying = () => running;

export function startMusic() {
  const ctx = unlock();
  if (!ctx || running) return;
  running = true;
  step = 0;
  nextTime = ctx.currentTime + 0.1;
  timer = window.setInterval(schedule, 25);
}

export function stopMusic() {
  running = false;
  if (timer !== null) window.clearInterval(timer);
  timer = null;
}

function schedule() {
  const a = audio();
  if (!a || !getSettings().music) return;
  while (nextTime < a.ctx.currentTime + LOOKAHEAD) {
    playStep(step, nextTime);
    nextTime += STEP * (step % 2 === 1 ? 0.94 : 1.06); // a touch of swing
    step++;
  }
}

function playStep(n: number, t: number) {
  const a = audio()!;
  const out = a.musicBus;
  const s = n % 16;
  const bar = Math.floor(n / 16);
  const phraseBar = bar % 8;
  const intro = bar < 2;
  const hit = (pattern: string) => pattern[s] === "x";

  // drums
  const kick = phraseBar % 2 === 1 ? KICK_B : KICK;
  if (hit(kick)) {
    tone(out, t, { freq: 150, to: 42, peak: 0.95, decay: 0.32 });
    noiseHit(out, t, { type: "highpass", freq: 4000, peak: 0.15, decay: 0.01 });
  }
  if (!intro) {
    const snare = phraseBar === 7 ? FILL : SNARE;
    if (hit(snare)) {
      tone(out, t, { type: "triangle", freq: 190, to: 150, peak: 0.35, decay: 0.08 });
      noiseHit(out, t, { freq: 1900, q: 0.7, peak: 0.6, decay: 0.16 });
      noiseHit(out, t + 0.03, { type: "highpass", freq: 5000, peak: 0.12, decay: 0.2 }); // room
    }
    if (hit(GHOST)) noiseHit(out, t, { freq: 2200, q: 0.8, peak: 0.14, decay: 0.06 });
  }
  if (hit(HATS)) noiseHit(out, t, { type: "highpass", freq: 8000, peak: s % 4 === 0 ? 0.16 : 0.1, decay: 0.035 });
  if (!intro && hit(OPEN)) noiseHit(out, t, { type: "highpass", freq: 7000, peak: 0.12, decay: 0.22 });

  // bass
  for (const [at, note, len] of RIFF[phraseBar]) {
    if (at !== s) continue;
    bass(out, t, midi(note), len * STEP, intro ? 500 : 1400);
  }

  if (intro) return;

  // stabs on the last offbeat of odd bars
  const stab = STABS[phraseBar];
  if (stab && s === 14) for (const nn of stab) tone(out, t, { type: "square", freq: midi(nn), peak: 0.035, attack: 0.004, decay: 0.16, detune: (Math.random() - 0.5) * 12 });

  // hook, every other phrase so it doesn't wear out
  if (Math.floor(bar / 8) % 2 === 1) {
    for (const [hb, hs, note, len] of HOOK) {
      if (hb === phraseBar && hs === s) {
        tone(out, t, { type: "sawtooth", freq: midi(note), peak: 0.05, attack: 0.01, decay: len * STEP * 0.9 });
        tone(out, t, { type: "square", freq: midi(note), peak: 0.03, attack: 0.01, decay: len * STEP * 0.9, detune: 7 });
      }
    }
  }

  // riser into the top of the phrase
  if (phraseBar === 7 && s === 0) noiseHit(out, t, { freq: 300, q: 2, peak: 0.18, attack: 16 * STEP * 0.9, decay: 0.05, sweepTo: 6000 });
}

function bass(out: AudioNode, t: number, f: number, len: number, cutoff: number) {
  const a = audio()!;
  const osc = a.ctx.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.value = f;
  const sub = a.ctx.createOscillator();
  sub.type = "sine";
  sub.frequency.value = f / 2;
  const drive = distortion(30);
  const filt = a.ctx.createBiquadFilter();
  filt.type = "lowpass";
  filt.Q.value = 8;
  filt.frequency.setValueAtTime(cutoff * 2.2, t);
  filt.frequency.exponentialRampToValueAtTime(cutoff * 0.35, t + len);
  const g = a.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.28, t + 0.008);
  g.gain.setValueAtTime(0.28, t + Math.max(0.01, len - 0.03));
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  const subG = a.ctx.createGain();
  subG.gain.setValueAtTime(0.0001, t);
  subG.gain.exponentialRampToValueAtTime(0.35, t + 0.008);
  subG.gain.exponentialRampToValueAtTime(0.0001, t + len);
  osc.connect(drive).connect(filt).connect(g).connect(out);
  sub.connect(subG).connect(out);
  osc.start(t);
  sub.start(t);
  osc.stop(t + len + 0.05);
  sub.stop(t + len + 0.05);
}
