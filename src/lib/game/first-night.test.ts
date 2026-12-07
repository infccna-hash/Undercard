/**
 * The First Night: rooms opening by deed, ceremonies, the checklist, and the
 * marks a player can (and can't) set.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import * as svc from "@/lib/game/fight-service";
import { playOutAs } from "@/test/ring-helpers";
import {
  beats, currentBeats, DONE, DOOR_ALONE, isSettableMark, laterBeats, nextCeremony, openRooms, PANELS, panelOpen, roomMark, ROOMS, showChecklist, VETERAN,
  type Deeds, type PanelKey,
} from "@/lib/game/first-night";
import { addFirstNightMarks, loadDeeds } from "@/lib/game/first-night-load";
import type { Profile } from "@/lib/types";

const fresh: Deeds = {
  fought: false, won: false, metSomeone: false, realFights: 0, skilled: false,
  vowed: false, ghostReady: false, inChapter: false, mentored: false,
};
const keys = (d: Deeds, marks: string[] = []) => openRooms(d, marks).map((r) => r.key).sort();

describe("rooms", () => {
  it("a brand-new fighter sees only the first rooms", () => {
    // The wall is the home page and the Floor holds your fights, so both are open from the start.
    expect(keys(fresh)).toEqual(["fighters", "fights", "gym", "puzzle", "settings", "stairwell"]);
    expect(ROOMS.find((r) => r.key === "fights")!.href).toBe("/floor");
  });

  it("each room opens on its own deed", () => {
    expect(keys({ ...fresh, fought: true, won: true })).toEqual(expect.arrayContaining(["lore", "chapters"]));
    expect(keys({ ...fresh, won: true })).not.toContain("intel");
    expect(keys({ ...fresh, metSomeone: true })).toContain("intel");
    expect(keys({ ...fresh, skilled: true })).toContain("loadout");
    expect(keys({ ...fresh, inChapter: true })).toContain("chapters");
    expect(keys({ ...fresh, realFights: 2 })).not.toContain("racks");
    expect(keys({ ...fresh, realFights: 3 })).toEqual(expect.arrayContaining(["racks", "stable", "rankings"]));
  });

  it("veterans keep every room", () => {
    expect(keys(fresh, [VETERAN])).toHaveLength(ROOMS.length);
  });

  it("every href in the old menu is still a room (the dashboard became the Floor; assignments are retired)", () => {
    const hrefs = ROOMS.map((r) => r.href);
    expect(hrefs).not.toContain("/dashboard");
    expect(hrefs).not.toContain("/assignments");
    for (const h of ["/floor", "/fighters", "/gym", "/stable", "/puzzle", "/leaderboard", "/intel", "/lore", "/loadout", "/racks", "/chapters", "/settings"]) {
      expect(hrefs).toContain(h);
    }
  });
});

describe("ceremonies", () => {
  it("nothing to announce before a deed", () => {
    expect(nextCeremony(fresh, [])).toBeNull();
  });

  it("a first win is one screen for every door it opens, then nothing more", () => {
    const d = { ...fresh, fought: true, won: true };
    const c = nextCeremony(d, [])!;
    expect(c.title).toBe("Two doors open");
    expect(c.rooms).toEqual(["lore", "chapters"]);
    expect(c.doors.map((x) => x.title)).toEqual(["Lore", "Chapters"]);
    expect(nextCeremony(d, c.rooms.map(roomMark))).toBeNull();
  });

  it("one door alone keeps its own title and line", () => {
    expect(nextCeremony({ ...fresh, fought: true }, [])).toBeNull(); // nothing new opens on a first fight now
    const c = nextCeremony({ ...fresh, metSomeone: true }, [])!;
    expect(c.title).toBe("Intel");
    expect(c.rooms).toEqual(["intel"]);
    expect(c.doors).toEqual([]);
  });

  it("rooms that share a group read as one door", () => {
    const c = nextCeremony({ ...fresh, realFights: 3 }, [roomMark("locker")])!;
    expect(c.title).toBe("The rest of the club");
    expect(c.rooms.sort()).toEqual(["racks", "rankings", "stable"]);
  });

  it("only rooms not yet announced are counted", () => {
    const d = { ...fresh, fought: true, won: true };
    const c = nextCeremony(d, [roomMark("lore")])!;
    expect(c.title).toBe("Chapters");
    expect(c.rooms).toEqual(["chapters"]);
  });

  it("veterans never get one", () => {
    expect(nextCeremony({ ...fresh, realFights: 9, won: true }, [VETERAN])).toBeNull();
  });
});

describe("checklist", () => {
  it("shows until every beat is done, or the player puts it away", () => {
    expect(showChecklist(fresh, [])).toBe(true);
    expect(showChecklist(fresh, [DONE])).toBe(false);
    expect(showChecklist(fresh, [VETERAN])).toBe(false);
    const all = { ...fresh, fought: true, won: true, metSomeone: true, vowed: true, ghostReady: true, realFights: 1 };
    expect(showChecklist(all, [DOOR_ALONE])).toBe(false);
    expect(showChecklist(all, [])).toBe(true); // the door is still open
  });

  it("the first night is three fighting steps; vow, ghost and door wait until they're done", () => {
    expect(beats(fresh, []).map((b) => b.key)).toEqual(["fight", "win", "real"]);
    expect(currentBeats(fresh, []).stage).toBe("first");
    const night = { ...fresh, fought: true, won: true, metSomeone: true };
    expect(currentBeats(night, [])).toMatchObject({ stage: "later" });
    expect(currentBeats(night, []).beats.map((b) => b.key)).toEqual(["vow", "ghost", "door"]);
    // A ghost fight counts as meeting someone.
    expect(beats({ ...fresh, metSomeone: true }, []).find((b) => b.key === "real")!.done).toBe(true);
  });

  it("any one door counts", () => {
    const door = (d: Deeds, m: string[] = []) => laterBeats(d, m).find((b) => b.key === "door")!.done;
    expect(door(fresh)).toBe(false);
    expect(door({ ...fresh, inChapter: true })).toBe(true);
    expect(door({ ...fresh, mentored: true })).toBe(true);
    expect(door(fresh, [DOOR_ALONE])).toBe(true);
  });
});

describe("panels", () => {
  const open = (d: Deeds, m: string[] = []) => (Object.keys(PANELS) as PanelKey[]).filter((k) => panelOpen(k, d, m));

  it("a brand-new fighter sees none of the extra panels", () => {
    expect(open(fresh)).toEqual([]);
  });

  it("they open as the fighter goes", () => {
    expect(open({ ...fresh, fought: true })).toEqual(["puzzle"]);
    expect(open({ ...fresh, fought: true, won: true })).toEqual(expect.arrayContaining(["blitz", "callout", "tonight", "style"]));
    expect(open({ ...fresh, fought: true, won: true })).not.toContain("rival");
    expect(open({ ...fresh, metSomeone: true })).toContain("rival");
  });

  it("veterans see every panel", () => {
    expect(open(fresh, [VETERAN])).toHaveLength(Object.keys(PANELS).length);
  });
});

describe("marks", () => {
  it("players can only set what is theirs to choose", () => {
    expect(isSettableMark(DONE)).toBe(true);
    expect(isSettableMark(DOOR_ALONE)).toBe(true);
    expect(isSettableMark(roomMark("intel"))).toBe(true);
    expect(isSettableMark(VETERAN)).toBe(false);
    expect(isSettableMark(roomMark("gym"))).toBe(false); // no ceremony to mark
    expect(isSettableMark("anything")).toBe(false);
  });
});

describe("against the database", () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
    globalThis.__harness = h;
  });
  const reload = async (id: string) => (await h.sql<Profile>(`select * from profiles where id = $1`, [id]))[0];

  it("new profiles start with no marks; house fighters (here before) are veterans", async () => {
    const me = await makeFighter(h, "newcomer");
    expect(me.first_night).toEqual([]);
    const [wall] = await h.sql<Profile>(`select * from profiles where handle = 'the_wall'`);
    expect(wall.first_night).toEqual([VETERAN]);
  });

  it("a Basement win opens Lore and Chapters, not Intel", async () => {
    const me = await makeFighter(h, "rookie");
    expect((await loadDeeds(me)).deeds).toMatchObject({ fought: false, won: false });
    let won = false;
    for (let i = 0; i < 5 && !won; i++) {
      const start = await svc.startPracticeFight(me, "coin_flip", "house");
      expect(start.ok).toBe(true);
      const f = await playOutAs(h, start.fightId!, me);
      won = f.winner_id === me.id;
    }
    expect(won).toBe(true);
    const { deeds, marks } = await loadDeeds(await reload(me.id));
    expect(deeds).toMatchObject({ fought: true, won: true, metSomeone: false, realFights: 0 });
    const open = openRooms(deeds, marks).map((r) => r.key);
    expect(open).toEqual(expect.arrayContaining(["lore", "chapters"]));
    expect(open).not.toContain("intel");
  });

  it("marks are added once and unknown marks are dropped", async () => {
    const me = await makeFighter(h, "marker");
    await addFirstNightMarks(me.id, [DOOR_ALONE, VETERAN, "junk"]);
    await addFirstNightMarks(me.id, [DOOR_ALONE, roomMark("lore")]);
    expect((await reload(me.id)).first_night).toEqual([DOOR_ALONE, roomMark("lore")]);
  });
});
