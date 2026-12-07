"use client";

/**
 * Undercard's sound. Everything is synthesised with the Web Audio API: no
 * audio files, nothing licensed, nothing to download. Two buses (effects and
 * music) under one master, with settings remembered per browser.
 *
 * Browsers only allow audio after the person interacts with the page, so the
 * context is created lazily on the first gesture (see unlock()).
 */

/** voices: house fighters' lines in the ring (text, not audio, but muted from the same place). */
export interface SoundSettings { sfx: boolean; music: boolean; voices: boolean }
const KEY = "uc:sound";
const DEFAULTS: SoundSettings = { sfx: true, music: false, voices: true };

let ctx: AudioContext | null = null;
let master: GainNode, sfxBus: GainNode, musicBus: GainNode;
let noiseBuf: AudioBuffer | null = null;
const listeners = new Set<(s: SoundSettings) => void>();

export function getSettings(): SoundSettings {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {}
  return DEFAULTS;
}

export function setSettings(next: Partial<SoundSettings>) {
  const s = { ...getSettings(), ...next };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
  if (ctx) {
    sfxBus.gain.setTargetAtTime(s.sfx ? 0.9 : 0, ctx.currentTime, 0.02);
    musicBus.gain.setTargetAtTime(s.music ? 0.55 : 0, ctx.currentTime, 0.15);
  }
  listeners.forEach((l) => l(s));
  return s;
}

export function onSettings(fn: (s: SoundSettings) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Create (or resume) the audio context. Call from a click/tap handler. */
export function unlock(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.7;
    // A gentle limiter so stacked hits never clip.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 12;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    master.connect(comp).connect(ctx.destination);
    sfxBus = ctx.createGain();
    musicBus = ctx.createGain();
    const s = getSettings();
    sfxBus.gain.value = s.sfx ? 0.9 : 0;
    musicBus.gain.value = s.music ? 0.55 : 0;
    sfxBus.connect(master);
    musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

export const audioReady = () => !!ctx && ctx.state === "running";
export function audio() {
  return ctx && ctx.state === "running" ? { ctx, sfxBus, musicBus, noise: noiseBuf! } : null;
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

type Out = AudioNode;

function env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

export function noiseHit(out: Out, t: number, o: { type?: BiquadFilterType; freq: number; q?: number; peak: number; attack?: number; decay: number; sweepTo?: number }) {
  const a = audio();
  if (!a) return;
  const src = a.ctx.createBufferSource();
  src.buffer = a.noise;
  src.playbackRate.value = 0.9 + Math.random() * 0.2;
  const f = a.ctx.createBiquadFilter();
  f.type = o.type ?? "bandpass";
  f.frequency.setValueAtTime(o.freq, t);
  if (o.sweepTo) f.frequency.exponentialRampToValueAtTime(o.sweepTo, t + (o.attack ?? 0.002) + o.decay);
  f.Q.value = o.q ?? 1;
  const g = a.ctx.createGain();
  env(g, t, o.peak, o.attack ?? 0.002, o.decay);
  src.connect(f).connect(g).connect(out);
  src.start(t, Math.random() * 1.5);
  src.stop(t + (o.attack ?? 0.002) + o.decay + 0.05);
}

export function tone(out: Out, t: number, o: { type?: OscillatorType; freq: number; to?: number; peak: number; attack?: number; decay: number; detune?: number }) {
  const a = audio();
  if (!a) return;
  const osc = a.ctx.createOscillator();
  osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(o.freq, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.attack ?? 0.003) + o.decay);
  if (o.detune) osc.detune.value = o.detune;
  const g = a.ctx.createGain();
  env(g, t, o.peak, o.attack ?? 0.003, o.decay);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + (o.attack ?? 0.003) + o.decay + 0.05);
}

let curve: Float32Array | null = null;
export function distortion(amount = 30) {
  const a = audio()!;
  const ws = a.ctx.createWaveShaper();
  if (!curve) {
    curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
    }
  }
  ws.curve = curve as Float32Array<ArrayBuffer>;
  ws.oversample = "2x";
  return ws;
}

// ---------------------------------------------------------------------------
// Fight effects
// ---------------------------------------------------------------------------

export type Sfx =
  | "strike" | "heavy" | "block" | "grapple" | "feint" | "stumble" | "trade" | "standoff"
  | "counter" | "flow" | "combo" | "ko" | "bell" | "crowd" | "lock" | "tap" | "tick";

export function sfx(kind: Sfx, when = 0) {
  if (!getSettings().sfx) return;
  const a = audio();
  if (!a) return;
  const t = a.ctx.currentTime + 0.01 + when;
  const o = a.sfxBus;
  switch (kind) {
    case "strike": // quick snap: a slap of mid noise and a tight click
      noiseHit(o, t, { type: "highpass", freq: 1800, peak: 0.7, decay: 0.07 });
      noiseHit(o, t, { freq: 900, q: 2, peak: 0.5, decay: 0.09 });
      tone(o, t, { freq: 220, to: 90, peak: 0.5, decay: 0.08 });
      break;
    case "heavy": { // the big one: sub thump through grit, then a body crunch
      tone(o, t, { freq: 140, to: 38, peak: 1, decay: 0.38 });
      const d = distortion(40);
      const g = a.ctx.createGain();
      g.gain.value = 0.35;
      d.connect(g).connect(o);
      tone(d, t, { type: "triangle", freq: 90, to: 45, peak: 0.9, decay: 0.25 });
      noiseHit(o, t, { type: "lowpass", freq: 2400, sweepTo: 300, peak: 0.9, decay: 0.22 });
      noiseHit(o, t + 0.015, { freq: 3500, q: 3, peak: 0.25, decay: 0.05 });
      break;
    }
    case "block": // a guard taking it: inharmonic clank over a dull pad thud
      tone(o, t, { type: "square", freq: 523, peak: 0.12, decay: 0.12 });
      tone(o, t, { type: "triangle", freq: 1397, peak: 0.18, decay: 0.18 });
      tone(o, t, { type: "sine", freq: 2311, peak: 0.08, decay: 0.25 });
      noiseHit(o, t, { type: "lowpass", freq: 900, peak: 0.6, decay: 0.08 });
      break;
    case "grapple": // bodies colliding, cloth dragging
      tone(o, t, { freq: 110, to: 60, peak: 0.7, decay: 0.2 });
      noiseHit(o, t, { freq: 500, q: 0.8, peak: 0.6, attack: 0.02, decay: 0.32, sweepTo: 250 });
      noiseHit(o, t + 0.12, { freq: 1200, q: 1.5, peak: 0.25, attack: 0.03, decay: 0.2 });
      break;
    case "feint": // a whoosh that goes nowhere
      noiseHit(o, t, { freq: 400, q: 1.6, peak: 1.4, attack: 0.08, decay: 0.2, sweepTo: 3200 });
      noiseHit(o, t + 0.04, { freq: 900, q: 1, peak: 0.5, attack: 0.05, decay: 0.15, sweepTo: 4500 });
      break;
    case "stumble": // gassed: a sagging wobble
      tone(o, t, { type: "triangle", freq: 300, to: 110, peak: 0.35, attack: 0.02, decay: 0.4 });
      noiseHit(o, t + 0.05, { type: "lowpass", freq: 500, peak: 0.3, decay: 0.2 });
      break;
    case "trade":
      sfx("strike", when);
      sfx("strike", when + 0.06);
      break;
    case "standoff":
      noiseHit(o, t, { freq: 700, q: 3, peak: 0.2, attack: 0.05, decay: 0.25, sweepTo: 1400 });
      break;
    case "counter": // a rising zap that snaps shut
      tone(o, t, { type: "sawtooth", freq: 220, to: 1760, peak: 0.18, attack: 0.01, decay: 0.16 });
      tone(o, t + 0.16, { type: "square", freq: 1760, peak: 0.12, decay: 0.08 });
      noiseHit(o, t + 0.16, { type: "highpass", freq: 3000, peak: 0.4, decay: 0.06 });
      break;
    case "flow": // a blip that climbs
      tone(o, t, { type: "square", freq: 660, peak: 0.08, decay: 0.06 });
      tone(o, t + 0.06, { type: "square", freq: 990, peak: 0.08, decay: 0.08 });
      break;
    case "combo": // a name landed: two bright bell strikes and the crowd lifts
      bell(o, t, 784, 0.35);
      bell(o, t + 0.14, 1175, 0.3);
      crowd(o, t + 0.05, 1.6, 0.25);
      break;
    case "bell":
      bell(o, t, 659, 0.5);
      break;
    case "ko": // three on the bell, and the place goes up
      bell(o, t, 587, 0.32);
      bell(o, t + 0.32, 587, 0.3);
      bell(o, t + 0.64, 587, 0.28);
      crowd(o, t + 0.1, 3, 0.3);
      tone(o, t, { freq: 90, to: 30, peak: 0.45, decay: 0.8 });
      break;
    case "crowd":
      crowd(o, t, 1.4, 0.22);
      break;
    case "lock": // combo thrown: a punchy latch
      tone(o, t, { type: "square", freq: 180, to: 90, peak: 0.25, decay: 0.07 });
      noiseHit(o, t, { type: "highpass", freq: 2500, peak: 0.35, decay: 0.04 });
      tone(o, t + 0.07, { type: "square", freq: 360, peak: 0.12, decay: 0.08 });
      break;
    case "tap":
      tone(o, t, { type: "triangle", freq: 1200, peak: 0.08, decay: 0.03 });
      break;
    case "tick": // one notch of the move dial: a dry, tiny click
      tone(o, t, { type: "square", freq: 2100, peak: 0.035, decay: 0.012 });
      break;
  }
}

function bell(out: Out, t: number, f: number, peak: number) {
  // A struck bell: a few inharmonic partials with long, different decays.
  const parts: [number, number, number][] = [[1, 1, 1.4], [2.76, 0.45, 0.9], [5.4, 0.25, 0.5], [8.93, 0.12, 0.3]];
  for (const [ratio, amp, dec] of parts) tone(out, t, { freq: f * ratio, peak: peak * amp, attack: 0.002, decay: dec });
}

function crowd(out: Out, t: number, dur: number, peak: number) {
  // A room full of people: layered band-limited noise swelling and fading.
  const a = audio();
  if (!a) return;
  for (const [freq, q, p] of [[600, 0.7, 1], [1300, 1.2, 0.6], [2600, 2, 0.3]] as const) {
    const src = a.ctx.createBufferSource();
    src.buffer = a.noise;
    src.loop = true;
    const f = a.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q;
    const g = a.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak * p, t + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    // a slow wobble so it breathes like voices, not hiss
    const lfo = a.ctx.createOscillator();
    lfo.frequency.value = 3 + Math.random() * 3;
    const lfoGain = a.ctx.createGain();
    lfoGain.gain.value = freq * 0.15;
    lfo.connect(lfoGain).connect(f.frequency);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random());
    lfo.start(t);
    src.stop(t + dur + 0.05);
    lfo.stop(t + dur + 0.05);
  }
}
