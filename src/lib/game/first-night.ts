/**
 * The First Night: a new fighter's first steps, and the rooms of the club
 * opening one at a time as they earn them.
 *
 * Pure rules only (no I/O), so they can be tested and shared by the header and
 * the dashboard. What a fighter has done comes in as `Deeds`; what they've
 * already seen (ceremonies, choices) is the `profiles.first_night` array.
 *
 * Nothing here blocks a page: a locked room is only left out of the menu (and
 * shown under More with what opens it). Links from the checklist, the
 * Chronicle or a friend still work.
 */

import type { Key } from "@/lib/i18n/dict";

export interface Deeds {
  /** Any finished fight, Basement fights included. */
  fought: boolean;
  /** Any fight won, Basement fights included. */
  won: boolean;
  /** Finished a fight against a real player or someone's ghost. */
  metSomeone: boolean;
  /** Real fights on the record (wins + losses + draws). */
  realFights: number;
  /** Owns at least one skill. */
  skilled: boolean;
  /** Has written their vow. */
  vowed: boolean;
  /** Their ghost has enough decisions to fight. */
  ghostReady: boolean;
  /** Belongs to a chapter. */
  inChapter: boolean;
  /** Has a mentor (offered, active or completed). */
  mentored: boolean;
}

/** Marks kept in profiles.first_night. */
export const VETERAN = "veteran";
export const DONE = "done";
export const DOOR_ALONE = "door:alone";
export const roomMark = (key: RoomKey) => `room:${key}`;

export type RoomKey =
  | "fights" | "fighters" | "gym" | "puzzle" | "settings" | "floor" | "stairwell" | "locker" | "contracts"
  | "intel" | "loadout" | "lore" | "chapters"
  | "stable" | "racks" | "rankings" | "assignments";

export interface Room {
  key: RoomKey;
  href: string;
  /** i18n key for the menu label. */
  label: Key;
  /** Kept in the always-visible strip once open; otherwise under More. */
  strip: boolean;
  /** Null: open from the first night. */
  opens: ((d: Deeds) => boolean) | null;
  /** i18n key: what opens it, shown under More while locked. */
  hint?: Key;
  /** The Doorman's line when it opens. Rooms sharing a ceremony name the same group. */
  ceremony?: { group: string; title: string; line: string };
}

const THE_REST = {
  group: "the-rest",
  title: "The rest of the club",
  line: "Three real fights. People know your name now. The rankings, the racks, the stable and the weekly assignment are open to you.",
};

export const ROOMS: Room[] = [
  { key: "fights", href: "/dashboard", label: "nav.fights", strip: true, opens: null },
  { key: "fighters", href: "/fighters", label: "nav.fighters", strip: true, opens: null },
  { key: "gym", href: "/gym", label: "nav.gym", strip: true, opens: null },
  {
    key: "floor", href: "/floor", label: "nav.floor", strip: true,
    opens: (d) => d.fought, hint: "rooms.hint.fight",
    ceremony: { group: "floor", title: "The Floor", line: "Every fight that isn't over yet. Yours, everyone else's to watch and call, and the ones somebody walked out of." },
  },
  {
    key: "stairwell", href: "/stairwell", label: "nav.stairwell", strip: true,
    opens: (d) => d.won, hint: "rooms.hint.win",
    ceremony: { group: "stairwell", title: "The Stairwell", line: "Leave a mark. Put one of your turns on the wall, and see who'd have played it better." },
  },
  { key: "puzzle", href: "/puzzle", label: "nav.puzzle", strip: true, opens: null },
  {
    key: "stable", href: "/stable", label: "nav.stable", strip: true,
    opens: (d) => d.realFights >= 3, hint: "rooms.hint.real3", ceremony: THE_REST,
  },
  {
    key: "rankings", href: "/leaderboard", label: "nav.rankings", strip: true,
    opens: (d) => d.realFights >= 3, hint: "rooms.hint.real3", ceremony: THE_REST,
  },
  {
    key: "intel", href: "/intel", label: "nav.intel", strip: false,
    opens: (d) => d.metSomeone, hint: "rooms.hint.met",
    ceremony: { group: "intel", title: "Intel", line: "You saw how they move. Write it down. Every fighter you meet leaves a file, and files can be passed on." },
  },
  {
    key: "lore", href: "/lore", label: "nav.lore", strip: false,
    opens: (d) => d.won, hint: "rooms.hint.win",
    ceremony: { group: "lore", title: "Lore", line: "You won one. Now the club wants your word: a vow, written once, never changed. Some doors down here aren't on any map." },
  },
  {
    key: "chapters", href: "/chapters", label: "nav.chapter", strip: false,
    opens: (d) => d.won || d.inChapter, hint: "rooms.hint.win",
    ceremony: { group: "chapters", title: "Chapters", line: "Nobody lasts down here alone for long. A chapter is a crew with a leader and house rules. Find one, or start your own." },
  },
  {
    key: "locker", href: "/locker", label: "nav.locker", strip: false,
    opens: (d) => d.inChapter || d.realFights >= 3, hint: "rooms.hint.locker",
    ceremony: { group: "locker", title: "The Locker Room", line: "They're talking about you. Your chapter has a room, members only, and it forgets after two weeks." },
  },
  {
    key: "loadout", href: "/loadout", label: "nav.loadout", strip: false,
    opens: (d) => d.skilled, hint: "rooms.hint.skill",
    ceremony: { group: "loadout", title: "Loadout", line: "Someone taught you something. Two edges at a time. Choose." },
  },
  {
    key: "racks", href: "/racks", label: "nav.racks", strip: false,
    opens: (d) => d.realFights >= 3, hint: "rooms.hint.real3", ceremony: THE_REST,
  },
  {
    key: "assignments", href: "/assignments", label: "nav.assignment", strip: false,
    opens: (d) => d.realFights >= 3, hint: "rooms.hint.real3", ceremony: THE_REST,
  },
  {
    key: "contracts", href: "/contracts", label: "nav.contracts", strip: false,
    opens: (d) => d.realFights >= 5, hint: "rooms.hint.real5",
    ceremony: { group: "contracts", title: "Contracts", line: "People pay for good work down here. Hire a sparring partner, or get hired. Never for a result." },
  },
  { key: "settings", href: "/settings", label: "nav.settings", strip: false, opens: null },
];

export function isVeteran(marks: readonly string[]) {
  return marks.includes(VETERAN);
}

export function isOpen(room: Room, deeds: Deeds, marks: readonly string[]) {
  return isVeteran(marks) || room.opens === null || room.opens(deeds);
}

export function openRooms(deeds: Deeds, marks: readonly string[]) {
  return ROOMS.filter((r) => isOpen(r, deeds, marks));
}

/**
 * The next ceremony to show: the first open room whose opening hasn't been
 * marked. Rooms that share a group are announced (and marked) together.
 */
export function nextCeremony(deeds: Deeds, marks: readonly string[]) {
  if (isVeteran(marks)) return null;
  const room = ROOMS.find((r) => r.ceremony && isOpen(r, deeds, marks) && !marks.includes(roomMark(r.key)));
  if (!room?.ceremony) return null;
  const group = ROOMS.filter((r) => r.ceremony?.group === room.ceremony!.group && isOpen(r, deeds, marks));
  return { ...room.ceremony, href: room.href, rooms: group.map((r) => r.key) };
}

export type BeatKey = "fight" | "win" | "vow" | "ghost" | "door" | "real";

export interface Beat {
  key: BeatKey;
  title: string;
  /** What the Doorman says while it's still ahead. */
  line: string;
  href: string;
  done: boolean;
}

/** The seven beats of the first night (picking a handle is the first, done by the time anyone sees this). */
export function beats(deeds: Deeds, marks: readonly string[]): Beat[] {
  return [
    {
      key: "fight", title: "Take your first fight", href: "/gym", done: deeds.fought,
      line: "The Wall covers up a lot. Go where the guard doesn't reach: grapple, shove, or make them come to you.",
    },
    {
      key: "win", title: "Win one", href: "/gym", done: deeds.won,
      line: "Every move shows its result before you commit. Read it, then pick the one that hurts most.",
    },
    {
      key: "vow", title: "Write your vow", href: "/lore", done: deeds.vowed,
      line: "One line, in your own words. It goes on your profile and can never be changed.",
    },
    {
      key: "ghost", title: "Wake your ghost", href: "/gym", done: deeds.ghostReady,
      line: "Play a few more fights. The club learns how you move, and something down here starts fighting like you while you sleep.",
    },
    {
      key: "door", title: "Pick a door", href: "/chapters", done: deeds.inChapter || deeds.mentored || marks.includes(DOOR_ALONE),
      line: "Join a chapter, wait for a mentor to vouch for you, or keep going alone.",
    },
    {
      key: "real", title: "Call out a real fighter", href: "/fighters", done: deeds.realFights > 0,
      line: "House fighters are practice. Find someone around your level and call them out by handle.",
    },
  ];
}

/** Whether the First Night checklist still belongs on the dashboard. */
export function showChecklist(deeds: Deeds, marks: readonly string[]) {
  if (isVeteran(marks) || marks.includes(DONE)) return false;
  return beats(deeds, marks).some((b) => !b.done);
}

/** Marks a player may set themselves (everything else is earned). */
export function isSettableMark(mark: string) {
  return mark === DONE || mark === DOOR_ALONE || ROOMS.some((r) => r.ceremony && roomMark(r.key) === mark);
}
