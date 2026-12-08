/* Rank tiers: display only, derived from respect. */

export const TIERS = [
  { name: "Rookie", min: -Infinity, color: "#c9d3e3", text: "#000" },
  { name: "Brawler", min: 950, color: "#12a150", text: "#fff" },
  { name: "Scrapper", min: 1050, color: "#1a8cff", text: "#fff" },
  { name: "Contender", min: 1150, color: "#7a3ff2", text: "#fff" },
  { name: "Headliner", min: 1300, color: "#ff3341", text: "#fff" },
  { name: "Champion", min: 1500, color: "#ffd21f", text: "#000" },
] as const;

export function tierFor(respect: number) {
  let i = 0;
  for (let k = 0; k < TIERS.length; k++) if (respect >= TIERS[k].min) i = k;
  const tier = TIERS[i];
  const next = TIERS[i + 1];
  const floor = Number.isFinite(tier.min) ? tier.min : 850;
  const progress = next ? Math.max(0, Math.min(1, (respect - floor) / (next.min - floor))) : 1;
  return { tier, next, progress, level: i + 1 };
}
