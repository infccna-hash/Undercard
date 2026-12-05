/**
 * The six gyms: who fights there, how each fighter thinks, and how hard each
 * one must measure. Pure data, so the roster sim (scripts/roster-sim.mts) can
 * measure every fighter against its band and the game can read the same
 * brains. Identities (ids, display names, tells) go to the database in their
 * own migration; how a fighter plays stays here, where the sim can check it.
 *
 * Design: "Undercard gyms: six cities, 30 house fighters".
 */
import type { Edge, Skill, Style as FightingStyle } from "./ring.ts";
import type { Brain } from "./ring-ai.ts";

export const GYM_KEYS = ["glasgow", "marseille", "lagos", "mexico_city", "osaka", "algiers"] as const;
export type GymKey = (typeof GYM_KEYS)[number];
export const isGymKey = (v: unknown): v is GymKey => (GYM_KEYS as readonly unknown[]).includes(v);

export interface Gym {
  key: GymKey;
  order: number; // 1..6, the career order
  city: string;
  name: string;
  fights: string; // one line: how this gym fights
  style: FightingStyle;
}

export const GYMS: readonly Gym[] = [
  { key: "glasgow", order: 1, city: "Glasgow", name: "Gorbals Lane", fights: "Guard up, takes it to the judges", style: "counterpuncher" },
  { key: "marseille", order: 2, city: "Marseille", name: "La Plaine", fights: "Ties you up and walks you to the ropes", style: "wrestler" },
  { key: "lagos", order: 3, city: "Lagos", name: "Surulere Iron", fights: "Heavy hands, spends stamina to the last point", style: "brawler" },
  { key: "mexico_city", order: 4, city: "Mexico City", name: "Gimnasio Tepito", fights: "Pressure, chains the second hit every turn", style: "brawler" },
  { key: "osaka", order: 5, city: "Osaka", name: "Shinsekai Garage", fights: "Feints and footwork, never where you aim", style: "outfighter" },
  { key: "algiers", order: 6, city: "Algiers", name: "Bab El Oued Boxing Club", fights: "Patient, waits for your heavy to counter", style: "counterpuncher" },
];

/** 1..4 are the regulars, 5 is the head. */
export type Rung = 1 | 2 | 3 | 4 | 5;
export const HEAD: Rung = 5;

export interface GymFighter {
  handle: string;
  name: string;
  gym: GymKey;
  rung: Rung;
  skill: Skill;
  brain: Brain;
}

/** Points share a fighter must take from the baseline, by rung, for each pair of gyms. */
const BANDS: Record<1 | 2 | 3, Record<Rung, [number, number]>> = {
  1: { 1: [0.15, 0.3], 2: [0.25, 0.4], 3: [0.35, 0.5], 4: [0.45, 0.6], 5: [0.55, 0.7] },
  2: { 1: [0.2, 0.35], 2: [0.3, 0.45], 3: [0.4, 0.55], 4: [0.5, 0.65], 5: [0.6, 0.75] },
  // A one-turn brain peaks around 75% vs BASELINE (measured 5 Dec 2026, 1,000 fights on each of two
  // seeds: Hadj heavy_hands + { feint: 3 } at wobble 1 = 74.1% / 75.5%; Kenji 73.5% / 73.7%), so the
  // last heads are 62-78, not the 70-85 first written before any measurement. Without depth or gear
  // nothing in the roster can sit higher; re-band this pair once, when weapons merge.
  3: { 1: [0.25, 0.4], 2: [0.35, 0.5], 3: [0.45, 0.6], 4: [0.55, 0.7], 5: [0.62, 0.78] },
};
export function bandOf(f: Pick<GymFighter, "gym" | "rung">): [number, number] {
  const order = GYMS.find((g) => g.key === f.gym)!.order;
  return BANDS[Math.ceil(order / 2) as 1 | 2 | 3][f.rung];
}

/**
 * Every gym fighter wobbles at least this much. With no wobble a fighter plays
 * the same fight every time: a player solves it once and replays the answer,
 * and two such brains decide a fight by who opens, not by strength.
 */
export const MIN_NOISE = 1;

/**
 * No habit weighs more than this on any one action. The habit is not linear:
 * past 5 a brain stops weighing the fight and just repeats the move. Measured
 * 5 Dec 2026 on Hadj Mokhtar (heavy_hands, wobble 1, 500 fights): feint 3
 * 75.0%, feint 5 74.2%, feint 8 7.0%. A tuner that tries 8 is not making a
 * fighter weaker in a readable way; it is breaking them.
 */
export const MAX_HABIT = 5;

/** The fixed baseline every gym fighter is measured against: a fresh fighter who thinks one turn. */
export const BASELINE: Brain = { depth: 1, noise: 3 };

const f = (gym: GymKey, rung: Rung, handle: string, name: string, skill: Skill, brain: Brain): GymFighter => ({ handle, name, gym, rung, skill, brain });

export const GYM_FIGHTERS: readonly GymFighter[] = [
  f("glasgow", 1, "wee_davie", "Wee Davie Kerr", "iron_guard", { depth: 1, noise: 8, style: { block: 4 } }),
  f("glasgow", 2, "mo_rashid", "Mo Rashid", "thick_skin", { depth: 1, noise: 13, style: { block: 4, parry: 3 } }),
  f("glasgow", 3, "siobhan_doyle", "Siobhan Doyle", "ring_general", { depth: 1, noise: 6, style: { block: 3, strike: 2 } }),
  f("glasgow", 4, "callum_rain", "Callum \"Rain\" Fraser", "iron_guard", { depth: 1, noise: 3, style: { block: 2, rest: 1 } }),
  f("glasgow", 5, "big_ally", "Big Ally McNab", "heavy_hands", { depth: 1, noise: 8, style: { block: 2, parry: 2 } }),

  f("marseille", 1, "karim_belkacem", "Karim Belkacem", "clinch_master", { depth: 1, noise: 22, style: { grapple: 5 } }),
  f("marseille", 2, "lucie_ortega", "Lucie Ortega", "quick_jab", { depth: 1, noise: 6.5, style: { shove: 4, advance: 3 } }),
  f("marseille", 3, "momo_diallo", "Momo Diallo", "clinch_master", { depth: 1, noise: 5.5, style: { grapple: 3, throw: 2 } }),
  f("marseille", 4, "theo_vidal", "Théo \"Le Mur\" Vidal", "clinch_master", { depth: 1, noise: 3, style: { grapple: 1, block: 0.5 } }),
  f("marseille", 5, "nadia_ferhat", "Nadia Ferhat", "heavy_hands", { depth: 1, noise: 1, style: { grapple: 1, shove: 0.5, throw: 0.5 } }),

  f("lagos", 1, "chidi_okafor", "Chidi Okafor", "clinch_master", { depth: 1, noise: 17.5, style: { heavy: 5 } }),
  f("lagos", 2, "bisi_adeyemi", "Bisi Adeyemi", "finisher", { depth: 1, noise: 12, style: { heavy: 4, charge: 3 } }),
  f("lagos", 3, "emeka_nwosu", "Emeka \"Small\" Nwosu", "thick_skin", { depth: 1, noise: 2, style: { heavy: 3, advance: 2 } }),
  f("lagos", 4, "funke_alade", "Funke Alade", "heavy_hands", { depth: 1, noise: 7.5, style: { heavy: 2, rest: 1 } }),
  f("lagos", 5, "tunde_bakare", "Tunde \"Generator\" Bakare", "finisher", { depth: 1, noise: 2, style: { heavy: 2, charge: 1 } }),

  f("mexico_city", 1, "beto_salinas", "Beto Salinas", "quick_jab", { depth: 1, noise: 23, style: { strike: 4, advance: 3 } }),
  f("mexico_city", 2, "lupita_cruz", "Lupita Cruz", "quick_jab", { depth: 1, noise: 12, style: { strike: 4 } }),
  f("mexico_city", 3, "el_chato", "El Chato Morales", "finisher", { depth: 1, noise: 6, style: { strike: 2, heavy: 2 } }),
  f("mexico_city", 4, "ximena_rios", "Ximena Ríos", "slippery", { depth: 1, noise: 1.5, style: { strike: 2, advance: 1 } }),
  f("mexico_city", 5, "la_guera", "La Güera Ruiz", "quick_jab", { depth: 1, noise: 1.5, style: { strike: 2, advance: 1 } }),

  f("osaka", 1, "yuto_hayashi", "Yuto Hayashi", "slippery", { depth: 1, noise: 7.5, style: { feint: 5 } }),
  f("osaka", 2, "aya_nishida", "Aya Nishida", "ring_general", { depth: 1, noise: 6, style: { retreat: 3, long_jab: 3 } }),
  f("osaka", 3, "ren_takeda", "Ren Takeda", "slippery", { depth: 1, noise: 4, style: { feint: 2, retreat: 2 } }),
  f("osaka", 4, "sora_ueda", "Sora Ueda", "ring_general", { depth: 1, noise: 2, style: { feint: 2, long_jab: 2 } }),
  f("osaka", 5, "kenji_mori", "Kenji Mori", "quick_jab", { depth: 1, noise: 1.5, style: { feint: 1, retreat: 1, long_jab: 1 } }),

  f("algiers", 1, "amine_bouzid", "Amine Bouzid", "iron_guard", { depth: 1, noise: 1, style: { parry: 5 } }),
  f("algiers", 2, "lyna_cherif", "Lyna Cherif", "finisher", { depth: 1, noise: 9.5, style: { parry: 3, block: 2 } }),
  f("algiers", 3, "sofiane_haddad", "Sofiane \"Zizou\" Haddad", "slippery", { depth: 1, noise: 3, style: { parry: 2, feint: 2 } }),
  f("algiers", 4, "rachid_ould_ali", "Rachid Ould Ali", "finisher", { depth: 1, noise: 1, style: { parry: 2, block: 1 } }),
  // Hadj: feint 3 and feint 5 are indistinguishable within noise (74.8% vs 73.5% pooled over
  // 1,000 fights, a 1.35-point gap at 0.6 SE); 3 is the lighter habit, so 3.
  f("algiers", 5, "hadj_mokhtar", "Hadj Mokhtar", "heavy_hands", { depth: 1, noise: 1, style: { feint: 3 } }),
];

/** Everything a gym fighter brings into the ring: their one skill and their gym's style. */
export function gymEdges(fighter: Pick<GymFighter, "gym" | "skill">): Edge[] {
  return [fighter.skill, GYMS.find((g) => g.key === fighter.gym)!.style];
}

export const gymFighter = (handle: string): GymFighter | undefined => GYM_FIGHTERS.find((x) => x.handle === handle);
