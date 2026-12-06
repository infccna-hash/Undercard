import type { Move } from "@/lib/game/engine";

export interface Profile {
  id: string;
  handle: string;
  display_name: string | null;
  /** The fighter currently sent in (stable_fighters.id). Null until the stable is set up. */
  active_fighter_id?: string | null;
  respect: number;
  blitz_rating?: number;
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
  last_seen_at: string | null;
  avatar_style: number;
  style: string | null;
  email_opt_in: boolean;
  locale: "en" | "fr" | "ar";
  vow: string | null;
  vow_at: string | null;
  legend_at: string | null;
  house_hidden: boolean;
  /** First Night marks: ceremonies seen and choices made (see lib/game/first-night.ts). */
  first_night?: string[];
  /** Can read reports and act on them at /admin (set by hand in the database). */
  moderator?: boolean;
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
  | "card_champion"
  | "sponsor"
  | "vouched_for"
  | "grudge_settled"
  | "war_hero"
  | "closer";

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
  quick: boolean;
  turn_seconds: number;
  tier: number;
  simultaneous?: boolean;
  blitz_delta_a?: number | null;
  blitz_delta_b?: number | null;
  /** The rack piece this fight took off a house fighter (set by settle_turn). */
  claimed_item?: string | null;
  /** Which stable fighter each side sent in (null for house fighters and older fights). */
  a_fighter_id?: string | null;
  b_fighter_id?: string | null;
  rule_key: string | null;
  grudge_id: string | null;
  board: unknown;
  a_style: string | null;
  b_style: string | null;
  created_at: string;
  accepted_at: string | null;
  last_action_at: string;
  finished_at: string | null;
}

export interface FightRound {
  fight_id: string;
  round: number;
  move_a: Move | "stumble" | "wait";
  move_b: Move | "stumble" | "wait";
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
  actor: "a" | "b" | null;
  board: import("@/lib/game/ring").Board | null;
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
  kind:
    | "comeback" | "giant_slayer" | "named_finish" | "first_name" | "house_cleaner" | "card_champion"
    | "keeper" | "hall" | "legend" | "season" | "grudge" | "war" | "mentor" | "closer";
  subject_id: string;
  other_id: string | null;
  chapter_id: string | null;
  fight_id: string | null;
  line: string;
  created_at: string;
}

export interface Notification {
  id: number;
  user_id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  created_at: string;
  read_at: string | null;
}

export interface Grudge {
  id: string;
  a_id: string;
  b_id: string;
  status: "offered" | "running" | "finished" | "declined";
  a_wins: number;
  b_wins: number;
  games: number;
  winner_id: string | null;
  created_at: string;
  finished_at: string | null;
}

export interface ChapterWar {
  id: string;
  chapter_a: string;
  chapter_b: string;
  declared_by: string | null;
  status: "declared" | "running" | "finished" | "declined";
  starts_at: string | null;
  ends_at: string | null;
  score_a: number;
  score_b: number;
  winner_chapter: string | null;
  created_at: string;
}

export interface Mentorship {
  mentee_id: string;
  mentor_id: string;
  status: "offered" | "active" | "completed" | "declined";
  fight_id: string | null;
  created_at: string;
  completed_at: string | null;
}

/** A rack tier: 1 worn, 2 clean, 3 signed. The championship (tier 4) has no piece. */
export type RackTier = 1 | 2 | 3;

/** One of the 24 pieces in the world (public.items). */
export interface Item {
  id: string;
  slug: string;
  fighter_handle: string;
  tier: RackTier;
  name: string;
  blurb: string;
  owner_id: string | null;
  fight_id: string | null;
  earned_at: string | null;
  price_cents: number;
}

/** One fighter in a player's stable (public.stable_fighters). */
export interface StableFighter {
  id: string;
  owner_id: string;
  name: string;
  avatar_style: number;
  style: string | null;
  bruises: number;
  bruises_at: string;
  created_at: string;
  retired_at: string | null;
}
