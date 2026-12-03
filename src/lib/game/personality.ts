/**
 * A fighter's identity, read from what they actually do: which kinds of
 * action they reach for, compared with an even spread. Pure:
 * personality.test.ts. Fed by the ghost model (opponents.ts), which already
 * counts every action a player has taken.
 */
import type { Action } from "./ring.ts";

export type Archetype = "counter" | "power" | "clinch" | "footwork" | "trickster" | "volume" | "allrounder";

const GROUPS: Record<Exclude<Archetype, "allrounder">, Action[]> = {
  counter: ["block", "parry", "rest"],
  power: ["heavy", "charge"],
  clinch: ["grapple", "throw", "shove"],
  footwork: ["advance", "retreat", "long_jab"],
  trickster: ["feint"],
  volume: ["strike"],
};
/** What a typical player's share of each group looks like, so a habit stands out against it, not against zero. */
const TYPICAL: Record<Exclude<Archetype, "allrounder">, number> = { counter: 0.2, power: 0.1, clinch: 0.07, footwork: 0.25, trickster: 0.05, volume: 0.3 };

export const PERSONALITY_MIN = 20;

export interface Personality {
  archetype: Archetype;
  /** Second-strongest lean, if it's clear. */
  lean: Archetype | null;
  favourites: { action: Action; share: number }[];
  /** 0 (all defence) .. 1 (all attack) */
  aggression: number;
  samples: number;
}

const ATTACK: Action[] = ["strike", "heavy", "grapple", "shove", "long_jab", "throw", "charge", "feint"];

export function personalityOf(counts: Partial<Record<Action, number>>): Personality | null {
  const total = Object.values(counts).reduce((s, n) => s + (n ?? 0), 0);
  if (total < PERSONALITY_MIN) return null;
  const share = (as: Action[]) => as.reduce((s, a) => s + (counts[a] ?? 0), 0) / total;
  const lift = (Object.keys(GROUPS) as (keyof typeof GROUPS)[])
    .map((g) => ({ g, lift: share(GROUPS[g]) / TYPICAL[g] }))
    .sort((x, y) => y.lift - x.lift);
  const top = lift[0];
  const archetype: Archetype = top.lift >= 1.3 ? top.g : "allrounder";
  const lean = archetype !== "allrounder" && lift[1].lift >= 1.2 ? lift[1].g : null;
  const favourites = (Object.entries(counts) as [Action, number][])
    .filter(([a, n]) => n > 0 && a !== "surge")
    .sort((x, y) => y[1] - x[1])
    .slice(0, 3)
    .map(([action, n]) => ({ action, share: n / total }));
  return { archetype, lean, favourites, aggression: share(ATTACK), samples: total };
}
