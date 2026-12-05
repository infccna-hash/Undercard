/**
 * House fighters talk. Pure: voices.test.ts.
 *
 * Which line is said is decided by the fight, never by chance: the same fight,
 * the same moment, the same side always gives the same line, for every viewer,
 * on every replay, in every language. The pick is a hash of
 * (fight id, step round, side, trigger) taken modulo a line count that is the
 * same in every language (VOICE_LINES), so switching language translates the
 * line instead of swapping it for another.
 *
 * The words live in the dictionary under voice.<handle>.<trigger>.<n>, in en,
 * fr and ar. Who talks, and how much, is data here.
 */
import type { Board, Side } from "./ring.ts";

export const VOICE_TRIGGERS = ["open", "hit", "hurt", "low", "lead", "win", "lose"] as const;
export type VoiceTrigger = (typeof VOICE_TRIGGERS)[number];

/** Lines per trigger, per fighter, in every language. */
export const VOICE_LINES = 2;

/** The house fighters who talk. Each needs every trigger × VOICE_LINES in every locale. */
export const VOICED = ["coin_flip", "the_wall", "haymaker", "the_liar", "clinch_king", "mirror_man", "counterpunch", "old_timer", "the_keeper"] as const;
export type Voiced = (typeof VOICED)[number];
export const isVoiced = (h: unknown): h is Voiced => (VOICED as readonly unknown[]).includes(h);

/** A hit this big gets a word in. */
export const BIG_HIT = 12;

/** FNV-1a, 32-bit. Stable across engines and runs; nothing random in here. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export interface VoiceStep {
  round: number; // the logged row's round: unique and stable for the whole fight
  turn: number;
  beat: number; // 1-based within the turn
  actor: Side;
  damage: number;
  board: Board; // right after the action
}

/**
 * What, if anything, `side` has to say about this step. `prev` is the board
 * before it; `end` is set only when this step finished the fight.
 */
export function voiceTrigger(step: VoiceStep, prev: Board | null, side: Side, end: { winner: Side | null } | null): VoiceTrigger | null {
  const them: Side = side === "a" ? "b" : "a";
  if (end) return end.winner === side ? "win" : end.winner === them ? "lose" : null;
  const share = (b: Board, s: Side) => b[s].hp / b[s].maxHp;
  const now = step.board;
  if (prev && share(prev, side) > 0.2 && share(now, side) <= 0.2) return "low";
  if (step.actor === them && step.damage >= BIG_HIT) return "hurt";
  if (step.actor === side && step.damage >= BIG_HIT) return "hit";
  if (prev && step.actor === side) {
    const lead = (b: Board) => share(b, side) - share(b, them);
    if (lead(prev) < 0 && lead(now) >= 0) return "lead";
  }
  // Their very first action: beat 1 of their first turn (a opens turn 1, b answers in turn 2).
  if (step.actor === side && step.beat === 1 && step.turn === (side === "a" ? 1 : 2)) return "open";
  return null;
}

/** Hit and hurt come up a lot; half of them pass in silence, decided by the same hash. */
const CHATTY: ReadonlySet<VoiceTrigger> = new Set(["hit", "hurt"]);

/** The dictionary key for this moment's line, or null for silence. */
export function voiceKey(fightId: string, step: VoiceStep, side: Side, handle: string, trigger: VoiceTrigger | null): string | null {
  if (!trigger || !isVoiced(handle)) return null;
  const h = hash32(`${fightId}|${step.round}|${side}|${trigger}`);
  if (CHATTY.has(trigger) && (h >>> 16) % 2 === 1) return null;
  return `voice.${handle}.${trigger}.${h % VOICE_LINES}`;
}
