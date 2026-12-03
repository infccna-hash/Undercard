/**
 * The Basement campaign, worked out from fights already on record: no state of
 * its own. Each house fighter is a stage with up to three stars (the highest
 * difficulty you've beaten them on). Every stage is open on one star, so you
 * can spar anyone; each win opens the next difficulty. With two stars on
 * every stage, the championship opens.
 *
 * Pure: campaign.test.ts.
 */
import { CHAMPION_TIER, MAX_TIER } from "./bots.ts";

export interface StageInput {
  id: string;
  handle: string;
}
export interface Win {
  opponent_id: string;
  tier: number;
}

export interface Stage {
  id: string;
  handle: string;
  index: number;
  stars: number; // 0..3
  open: boolean;
  /** Difficulties you can pick right now: 1 up to one past your best. */
  tiers: number[];
}

export interface Campaign {
  stages: Stage[];
  stars: number;
  maxStars: number;
  championOpen: boolean;
  champion: boolean;
  title: CampaignTitle | null;
  nextTitle: { title: CampaignTitle; stars: number } | null;
}

export type CampaignTitle = "regular" | "veteran" | "legend" | "champion";

/** Stars needed for each title, as a share of all stars on offer (so it scales with the ladder). */
const TITLE_SHARE: [CampaignTitle, number][] = [
  ["regular", 1 / 3],
  ["veteran", 2 / 3],
  ["legend", 1],
];

export const CHAMPION_HANDLE = "the_keeper";

export function campaignProgress(house: StageInput[], wins: Win[]): Campaign {
  const best = new Map<string, number>();
  let champion = false;
  for (const w of wins) {
    if (w.tier >= CHAMPION_TIER) champion = true;
    best.set(w.opponent_id, Math.max(best.get(w.opponent_id) ?? 0, Math.min(w.tier, MAX_TIER)));
  }
  const stages: Stage[] = house.map((h, index) => {
    const stars = best.get(h.id) ?? 0;
    return { id: h.id, handle: h.handle, index, stars, open: false, tiers: [] };
  });
  for (const s of stages) {
    s.open = true;
    s.tiers = Array.from({ length: Math.min(MAX_TIER, s.stars + 1) }, (_, k) => k + 1);
  }
  const stars = stages.reduce((n, s) => n + s.stars, 0);
  const maxStars = stages.length * MAX_TIER;
  const championOpen = stages.length > 0 && stages.every((s) => s.stars >= 2);

  let title: CampaignTitle | null = null;
  let nextTitle: Campaign["nextTitle"] = null;
  for (const [t, share] of TITLE_SHARE) {
    const need = Math.ceil(maxStars * share);
    if (stars >= need) title = t;
    else if (!nextTitle) nextTitle = { title: t, stars: need };
  }
  if (champion) title = "champion";
  return { stages, stars, maxStars, championOpen, champion, title, nextTitle };
}

/** Can this tier be played against this house fighter right now? Null if yes, or the reason. */
export function tierProblem(c: Campaign, opponentId: string, tier: number): string | null {
  if (tier === CHAMPION_TIER) return c.championOpen ? null : "The championship opens once every house fighter has two stars from you.";
  const stage = c.stages.find((s) => s.id === opponentId);
  if (!stage) return null; // not on the ladder (the Hour's fighter): any normal fight
  if (!stage.tiers.includes(tier)) return `Beat them on ${tier - 1} star${tier - 1 === 1 ? "" : "s"} first.`;
  return null;
}
