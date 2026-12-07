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
    // The wall is the home page now, so it's open from the first night.
    key: "stairwell", href: "/", label: "nav.stairwell", strip: true,
    opens: null,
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

const COUNT_WORDS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];

export interface Ceremony {
  title: string;
  line: string;
  href: string;
  /** Every room this screen announces (and marks when it closes). */
  rooms: RoomKey[];
  /** One entry per door when several groups open at once; empty for a single door. */
  doors: { title: string; line: string; href: string }[];
}

/**
 * The next ceremony to show. Every room that has opened and hasn't been
 * announced goes on ONE screen, so a first win (which opens several rooms at
 * once) is one pop-up, not one per room. Rooms that share a group read as one door.
 */
export function nextCeremony(deeds: Deeds, marks: readonly string[]): Ceremony | null {
  if (isVeteran(marks)) return null;
  const fresh = ROOMS.filter((r) => r.ceremony && isOpen(r, deeds, marks) && !marks.includes(roomMark(r.key)));
  if (!fresh.length) return null;
  const groups = [...new Set(fresh.map((r) => r.ceremony!.group))];
  // A group is announced whole: its rooms that are open, seen or not, so the marks stay together.
  const rooms = ROOMS.filter((r) => r.ceremony && groups.includes(r.ceremony.group) && isOpen(r, deeds, marks)).map((r) => r.key);
  const first = fresh[0];
  if (groups.length === 1) return { ...first.ceremony!, href: first.href, rooms, doors: [] };
  const doors = groups.map((g) => {
    const r = fresh.find((x) => x.ceremony!.group === g)!;
    return { title: r.ceremony!.title, line: r.ceremony!.line, href: r.href };
  });
  return {
    title: `${COUNT_WORDS[groups.length] ?? groups.length} doors open`,
    line: "You've earned more of the club. They're in the menu now; take them one at a time.",
    href: first.href,
    rooms,
    doors,
  };
}

export type BeatKey = "fight" | "win" | "real" | "vow" | "ghost" | "door";

export interface Beat {
  key: BeatKey;
  title: string;
  /** What the Doorman says while it's still ahead. */
  line: string;
  href: string;
  done: boolean;
}

/**
 * The first night itself, after picking a handle: three steps, all about
 * fighting. Everything else waits in laterBeats until these are done.
 */
export function beats(deeds: Deeds, _marks: readonly string[]): Beat[] {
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
      key: "real", title: "Fight a real person", href: "/fighters", done: deeds.metSomeone,
      line: "House fighters are practice. Find someone around your level and call them out by handle.",
    },
  ];
}

/** What comes after the first night, offered once its three steps are done. */
export function laterBeats(deeds: Deeds, marks: readonly string[]): Beat[] {
  return [
    {
      key: "vow", title: "Write your vow", href: "/lore", done: deeds.vowed,
      line: "One line, in your own words. It goes on your profile and can never be changed, so take your time.",
    },
    {
      key: "ghost", title: "Wake your ghost", href: "/gym", done: deeds.ghostReady,
      line: "Play a few more fights. The club learns how you move, and something down here starts fighting like you while you sleep.",
    },
    {
      key: "door", title: "Pick a door", href: "/chapters", done: deeds.inChapter || deeds.mentored || marks.includes(DOOR_ALONE),
      line: "Join a chapter, wait for a mentor to vouch for you, or keep going alone.",
    },
  ];
}

/** The steps to show now: the first night until it's done, then the later ones. */
export function currentBeats(deeds: Deeds, marks: readonly string[]): { stage: "first" | "later"; beats: Beat[] } {
  const first = beats(deeds, marks);
  return first.some((b) => !b.done) ? { stage: "first", beats: first } : { stage: "later", beats: laterBeats(deeds, marks) };
}

/** Whether the First Night checklist still belongs on the page. */
export function showChecklist(deeds: Deeds, marks: readonly string[]) {
  if (isVeteran(marks) || marks.includes(DONE)) return false;
  return currentBeats(deeds, marks).beats.some((b) => !b.done);
}

/** A new fighter's first Basement fights (finished ones before this) are kept small: basic moves, no trap, short result. */
export const LEARNER_FIGHTS = 2;

/**
 * Dashboard panels follow the same idea as the rooms: a new fighter sees only
 * what they can use yet. Each panel opens on a deed; veterans see them all.
 * When a panel moves to another page, its guard moves with it.
 */
export type PanelKey =
  | "record" | "style" | "puzzle" | "blitz" | "rule" | "regulars" | "tonight" | "live" | "online"
  | "rival" | "season" | "lore" | "callout" | "mindgames" | "chapter" | "assignment";

export const PANELS: Record<PanelKey, (d: Deeds) => boolean> = {
  /** Respect, rank and bruises on the player card. */
  record: (d) => d.fought,
  puzzle: (d) => d.fought,
  live: (d) => d.fought,
  online: (d) => d.fought,
  style: (d) => d.won,
  blitz: (d) => d.won,
  tonight: (d) => d.won,
  callout: (d) => d.won,
  lore: (d) => d.won,
  chapter: (d) => d.won || d.inChapter,
  regulars: (d) => d.metSomeone,
  rival: (d) => d.metSomeone,
  rule: (d) => d.realFights >= 1,
  season: (d) => d.realFights >= 3,
  assignment: (d) => d.realFights >= 3,
  mindgames: (d) => d.realFights >= 3,
};

export function panelOpen(key: PanelKey, deeds: Deeds, marks: readonly string[]) {
  return isVeteran(marks) || PANELS[key](deeds);
}

/** Marks a player may set themselves (everything else is earned). */
export function isSettableMark(mark: string) {
  return mark === DONE || mark === DOOR_ALONE || ROOMS.some((r) => r.ceremony && roomMark(r.key) === mark);
}
