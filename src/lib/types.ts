import type { Move } from "@/lib/game/engine";

export interface Profile {
  id: string;
  handle: string;
  display_name: string | null;
  respect: number;
  wins: number;
  losses: number;
  draws: number;
  bruises: number;
  bruises_at: string;
  created_at: string;
  is_house: boolean;
  house_style: string | null;
  house_tell: string | null;
  house_order: number | null;
  welcomed_at: string | null;
  report_seen_at: string;
  ghost_wins: number;
  ghost_losses: number;
  equipped_skills: string[];
  vow: string | null;
  vow_at: string | null;
  legend_at: string | null;
  house_hidden: boolean;
}

export type FightMode = "live" | "house" | "ghost" | "card";

export type ScarKind =
  | "first_blood"
  | "knockout_artist"
  | "comeback"
  | "giant_slayer"
  | "iron_jaw"
  | "full_distance"
  | "house_cleaner"
  | "card_champion";

export interface Scar {
  user_id: string;
  kind: ScarKind;
  fight_id: string | null;
  earned_at: string;
}

export interface FightCard {
  id: string;
  chapter_id: string;
  week_start: string;
  size: 4 | 8;
  status: "running" | "finished";
  champion_id: string | null;
  created_at: string;
  finished_at: string | null;
}

export interface FightCardMatch {
  card_id: string;
  round: number;
  slot: number;
  a_id: string | null;
  b_id: string | null;
  seed_a: number | null;
  seed_b: number | null;
  fight_id: string | null;
  winner_id: string | null;
}

export type FightStatus = "pending" | "active" | "finished" | "declined" | "cancelled";

export interface Fight {
  id: string;
  challenger_id: string;
  opponent_id: string;
  chapter_id: string | null;
  status: FightStatus;
  current_round: number;
  a_hp: number | null;
  a_max_hp: number | null;
  a_stamina: number | null;
  b_hp: number | null;
  b_max_hp: number | null;
  b_stamina: number | null;
  winner_id: string | null;
  end_reason: "knockout" | "decision" | "double_knockout" | "forfeit" | "towel" | null;
  mode: FightMode;
  rated: boolean;
  card_id: string | null;
  a_skills: string[];
  b_skills: string[];
  a_counter: boolean;
  b_counter: boolean;
  respect_delta_a: number | null;
  respect_delta_b: number | null;
  created_at: string;
  accepted_at: string | null;
  last_action_at: string;
  finished_at: string | null;
}

export interface FightRound {
  fight_id: string;
  round: number;
  move_a: Move | "stumble";
  move_b: Move | "stumble";
  damage_to_a: number;
  damage_to_b: number;
  exchange: "a" | "b" | "trade" | "standoff";
  narration: string;
  turn: number | null;
  beat: number | null;
  bonus_a: number;
  bonus_b: number;
  tags: import("@/lib/game/engine").BeatTag[];
  a_hp: number;
  b_hp: number;
  a_stamina: number;
  b_stamina: number;
  created_at: string;
}

export interface Chapter {
  id: string;
  is_house?: boolean;
  name: string;
  slug: string;
  motto: string | null;
  house_rules: string[];
  leader_id: string;
  created_at: string;
}

export interface ChapterMember {
  chapter_id: string;
  user_id: string;
  role: "leader" | "member";
  joined_at: string;
}

export interface Assignment {
  id: string;
  week_start: string;
  title: string;
  body: string;
  respect_reward: number;
}

/** Result shape for every server action used with useActionState. */
export type ActionState = { error?: string; ok?: string } | null;

export interface ChronicleEntry {
  id: string;
  key: string;
  kind: "comeback" | "giant_slayer" | "named_finish" | "first_name" | "house_cleaner" | "card_champion" | "keeper" | "hall" | "legend";
  subject_id: string;
  other_id: string | null;
  chapter_id: string | null;
  fight_id: string | null;
  line: string;
  created_at: string;
}
