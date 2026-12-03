/**
 * The cult layer's pure rules. Shared by the server (which awards things) and
 * the UI (which shows them). No I/O here, so it's all testable.
 */

// ---------------------------------------------------------------------------
// The Unwritten: secret pages
// ---------------------------------------------------------------------------

export const LORE_PAGES = [
  "first_night",
  "the_count",
  "old_wounds",
  "a_name",
  "every_name",
  "the_answer",
  "the_basement",
  "the_vow",
  "the_ghost",
  "the_clock",
  "the_hour",
  "the_keeper",
  "the_hall",
  "the_last_page",
] as const;
export type LorePage = (typeof LORE_PAGES)[number];

export function isLorePage(v: unknown): v is LorePage {
  return typeof v === "string" && (LORE_PAGES as readonly string[]).includes(v);
}

/**
 * `hint` is all a fighter sees until they find the page. It points the way
 * without spelling it out. `text` is the page itself.
 */
export const LORE: Record<LorePage, { title: string; hint: string; text: string[] }> = {
  first_night: {
    title: "The first night",
    hint: "Finish a fight.",
    text: [
      "Nobody remembers who threw the first punch down here. The building upstairs has been a dozen things since. The Basement stayed a basement.",
      "It's called the undercard because there is no main event. Nobody headlines. Every fight is the one before the one that matters, and that's the point: the only person watching is the one in front of you.",
      "You came down the stairs. Most people never do.",
    ],
  },
  the_count: {
    title: "On losing",
    hint: "Lose one.",
    text: [
      "The old hands say you haven't started until you've lost. Winning teaches you what you already knew. Losing shows you the hole in your guard, and only the person who found it can show you.",
      "Shake their hand. Remember what they threw. Come back.",
    ],
  },
  old_wounds: {
    title: "Old wounds",
    hint: "Step into the ring already carrying three bruises.",
    text: [
      "Bruises fade on their own clock, not yours. Fighting through them is a choice the Basement lets you make and never makes for you.",
      "The ones who last learn when to wait a night. The ones who become stories usually didn't.",
    ],
  },
  a_name: {
    title: "Names",
    hint: "Land something that has a name.",
    text: [
      "Some sequences are older than anyone in the room. They were here before the house fighters, and the people who found them gave them names and kept the names to themselves.",
      "There are five. You know one now. Nobody will tell you the others; that isn't how it works. Find them in the ring, or don't find them at all.",
    ],
  },
  every_name: {
    title: "The five",
    hint: "Know every name.",
    text: [
      "Five names, and you've said all of them with your hands. Fewer people than you'd think get here.",
      "Knowing them is not the same as being able to land them on someone who knows them too. That's the next lesson, and there's no page for it.",
    ],
  },
  the_answer: {
    title: "The answer",
    hint: "Stop what they throw, then make them pay for it.",
    text: [
      "A good guard isn't a wall, it's a question. When they commit and you're not there, they owe you, and the bill comes due on your very next turn.",
      "Every position is a promise. Read what they can do from where they stand and you'll always have an answer ready.",
    ],
  },
  the_basement: {
    title: "Down here",
    hint: "Beat everyone in the Basement.",
    text: [
      "The eight of them never leave. They spar with everyone who comes down the stairs, and they've each been beaten before, but rarely by the same person.",
      "Coin Flip once said the house fighters are the walls of the Basement: you push on them to find out where you are. You know where you are now.",
      "There's a ninth. He isn't on the wall.",
    ],
  },
  the_vow: {
    title: "The vow",
    hint: "Say it out loud.",
    text: [
      "You wrote it yourself and it can't be taken back. That's what makes it a vow and not a bio.",
      "When someone becomes a legend, their vow is written into the Chronicle next to their name. Most people say they'd write something different if they had the chance. Nobody gets the chance.",
    ],
  },
  the_ghost: {
    title: "What stays behind",
    hint: "Fight someone who isn't there.",
    text: [
      "Every fighter leaves their habits behind in the Basement, whether they want to or not. The ghost isn't them. It's what they keep doing without thinking.",
      "Beat a ghost and you've beaten a habit. Beat the person and you've beaten someone who can change. Know the difference.",
    ],
  },
  the_clock: {
    title: "After midnight",
    hint: "Finish a fight in the small hours.",
    text: [
      "The Basement doesn't close, but it gets quieter after midnight, and quiet is when people talk.",
      "They say the ninth one comes down when the month runs out. The last Friday, late, for three hours, and then he's gone until the next one. They call it the Hour.",
      "If you want to find the door, it's at /the-hour. It won't open early.",
    ],
  },
  the_hour: {
    title: "The hour",
    hint: "Be there when it happens.",
    text: [
      "Three hours a month when the Keeper comes down. Everyone who fights during the Hour, win or lose, gets a page for having been there.",
      "Being there is most of it. It always was.",
    ],
  },
  the_keeper: {
    title: "The keeper",
    hint: "Beat the one who keeps the book.",
    text: [
      "The Keeper writes everything down: who you fought, what you threw first, what you threw when you were scared. He's the reason the Chronicle exists.",
      "He sees every line you could take, three turns deep. You beat him by finding the one he can't answer. He'll write that down too.",
    ],
  },
  the_hall: {
    title: "The hall",
    hint: "Beat a legend who isn't there.",
    text: [
      "Legends don't retire. Their ghosts stay in the Hall for as long as the Basement stands, so every new fighter can measure themselves against what the old ones did without thinking.",
      "You beat one. Somewhere, a legend's habit just lost. It happens less often than you'd think.",
    ],
  },
  the_last_page: {
    title: "The last page",
    hint: "Read everything else.",
    text: [
      "There's nothing written here, and there never was. The book ends where you are.",
      "Everything you've read was written by someone who came down the stairs before you. The next page is yours. Go and fight something worth writing down.",
    ],
  },
};

// ---------------------------------------------------------------------------
// The Hour: last Friday of each month, 21:00 to 24:00 UTC (22:00 to 01:00 in Algiers)
// ---------------------------------------------------------------------------

export const HOUR_START_UTC = 21;
export const HOUR_LENGTH_H = 3;

function lastFridayStart(year: number, month: number) {
  const lastDay = new Date(Date.UTC(year, month + 1, 0));
  const back = (lastDay.getUTCDay() - 5 + 7) % 7;
  return new Date(Date.UTC(year, month, lastDay.getUTCDate() - back, HOUR_START_UTC));
}

/** The Hour that's open now, or the next one. */
export function hourWindow(now: Date = new Date()) {
  let start = lastFridayStart(now.getUTCFullYear(), now.getUTCMonth());
  let end = new Date(start.getTime() + HOUR_LENGTH_H * 3_600_000);
  if (now >= end) {
    start = lastFridayStart(now.getUTCFullYear(), now.getUTCMonth() + 1);
    end = new Date(start.getTime() + HOUR_LENGTH_H * 3_600_000);
  }
  return { start, end, open: now >= start && now < end };
}

export const isHourOpen = (now: Date = new Date()) => hourWindow(now).open;

/** "Small hours": midnight to four, UTC. */
export const isSmallHours = (now: Date = new Date()) => now.getUTCHours() < 4;

// ---------------------------------------------------------------------------
// Standing in the order: earned by deeds, not respect
// ---------------------------------------------------------------------------

export const ORDER = [
  { key: "stranger", title: "Stranger", meaning: "Hasn't finished a fight yet." },
  { key: "initiate", title: "Initiate", meaning: "Has come down the stairs and fought." },
  { key: "blooded", title: "Blooded", meaning: "Carries their first scar." },
  { key: "marked", title: "Marked", meaning: "Three scars or more." },
  { key: "old_hand", title: "Old hand", meaning: "Five scars and ten wins against real fighters." },
  { key: "legend", title: "Legend", meaning: "Their ghost stays in the Hall for good." },
] as const;
export type OrderKey = (typeof ORDER)[number]["key"];

export interface Deeds {
  fought: boolean;
  scars: number;
  wins: number; // wins against real fighters (the W–L record)
  legend: boolean;
}

export function orderRank(d: Deeds) {
  const key: OrderKey = d.legend
    ? "legend"
    : d.scars >= 5 && d.wins >= 10
      ? "old_hand"
      : d.scars >= 3
        ? "marked"
        : d.scars >= 1
          ? "blooded"
          : d.fought
            ? "initiate"
            : "stranger";
  return ORDER.find((o) => o.key === key)!;
}

/** Legends: 25 wins against real fighters, five scars, and Contender respect. */
export const LEGEND_RULES = { wins: 25, scars: 5, respect: 1150 } as const;

export function qualifiesAsLegend(p: { wins: number; respect: number; is_house: boolean }, scars: number) {
  return !p.is_house && p.wins >= LEGEND_RULES.wins && scars >= LEGEND_RULES.scars && p.respect >= LEGEND_RULES.respect;
}

// ---------------------------------------------------------------------------
// Vows
// ---------------------------------------------------------------------------

export const VOW_MAX = 90;

export function checkVow(raw: unknown): { ok: true; vow: string } | { ok: false; error: string } {
  const vow = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (vow.length < 3) return { ok: false, error: "Say something. Three characters at least." };
  if (vow.length > VOW_MAX) return { ok: false, error: `Keep it to ${VOW_MAX} characters.` };
  if (/https?:\/\/|www\.|\.[a-z]{2,}\//i.test(vow)) return { ok: false, error: "No links. A vow is words." };
  if (/@\w/.test(vow)) return { ok: false, error: "Leave other fighters' names out of it." };
  return { ok: true, vow };
}
