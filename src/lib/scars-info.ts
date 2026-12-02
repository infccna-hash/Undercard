import type { ScarKind } from "@/lib/types";

/** Display names and how each scar is earned. Shared by server rules and UI. */
export const SCARS_INFO: Record<ScarKind, { title: string; how: string }> = {
  first_blood: { title: "First blood", how: "Win your first fight." },
  knockout_artist: { title: "Knockout artist", how: "Win by knockout." },
  comeback: { title: "Comeback", how: "Win after falling to a quarter of your health or less." },
  giant_slayer: { title: "Giant slayer", how: "Beat someone with at least 150 more respect than you." },
  iron_jaw: { title: "Iron jaw", how: "Win while carrying 6 or more bruises." },
  full_distance: { title: "Full distance", how: "Go all five turns." },
  house_cleaner: { title: "House cleaner", how: "Beat all eight house fighters in The Basement." },
  card_champion: { title: "Card champion", how: "Win your chapter's weekly fight card." },
};

export const SCAR_ORDER = Object.keys(SCARS_INFO) as ScarKind[];
