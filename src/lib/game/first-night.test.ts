/**
 * The First Night: rooms opening by deed, ceremonies, the checklist, and the
 * marks a player can (and can't) set.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import * as svc from "@/lib/game/fight-service";
import { playOutAs } from "@/test/ring-helpers";
import {
  beats, DONE, DOOR_ALONE, isSettableMark, nextCeremony, openRooms, roomMark, ROOMS, showChecklist, VETERAN, type Deeds,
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
    expect(keys(fresh)).toEqual(["fighters", "fights", "gym", "puzzle", "settings"]);
  });

  it("each room opens on its own deed", () => {
    expect(keys({ ...fresh, fought: true })).toContain("floor");
    expect(keys({ ...fresh, fought: true, won: true })).toEqual(expect.arrayContaining(["lore", "chapters"]));
    expect(keys({ ...fresh, won: true })).not.toContain("intel");
    expect(keys({ ...fresh, metSomeone: true })).toContain("intel");
    expect(keys({ ...fresh, skilled: true })).toContain("loadout");
    expect(keys({ ...fresh, inChapter: true })).toContain("chapters");
    expect(keys({ ...fresh, realFights: 2 })).not.toContain("racks");
    expect(keys({ ...fresh, realFights: 3 })).toEqual(expect.arrayContaining(["racks", "stable", "rankings", "assignments"]));
  });

  it("veterans keep every room", () => {
    expect(keys(fresh, [VETERAN])).toHaveLength(ROOMS.length);
  });

  it("every href in the old menu is still a room", () => {
    const hrefs = ROOMS.map((r) => r.href);
    for (const h of ["/dashboard", "/fighters", "/gym", "/stable", "/puzzle", "/leaderboard", "/intel", "/lore", "/loadout", "/racks", "/chapters", "/assignments", "/settings"]) {
      expect(hrefs).toContain(h);
    }
  });
});

describe("ceremonies", () => {
  it("nothing to announce before a deed", () => {
    expect(nextCeremony(fresh, [])).toBeNull();
  });

  it("a room is announced once, then marked", () => {
    const d = { ...fresh, fought: true, won: true };
    const first = nextCeremony(d, []);
    expect(first?.rooms).toEqual(["floor"]);
    const second = nextCeremony(d, [roomMark("floor")]);
    expect(second?.rooms).toEqual(["lore"]);
    const third = nextCeremony(d, [roomMark("floor"), roomMark("lore")]);
    expect(third?.rooms).toEqual(["chapters"]);
    expect(nextCeremony(d, [roomMark("floor"), roomMark("lore"), roomMark("chapters")])).toBeNull();
  });

  it("rooms that open together are announced together", () => {
    const c = nextCeremony({ ...fresh, realFights: 3 }, []);
    expect(c?.title).toBe("The rest of the club");
    expect(c?.rooms.sort()).toEqual(["assignments", "racks", "rankings", "stable"]);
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
    const all = { ...fresh, fought: true, won: true, vowed: true, ghostReady: true, realFights: 1 };
    expect(showChecklist(all, [DOOR_ALONE])).toBe(false);
    expect(showChecklist(all, [])).toBe(true); // the door is still open
  });

  it("any one door counts", () => {
    const door = (d: Deeds, m: string[] = []) => beats(d, m).find((b) => b.key === "door")!.done;
    expect(door(fresh)).toBe(false);
    expect(door({ ...fresh, inChapter: true })).toBe(true);
    expect(door({ ...fresh, mentored: true })).toBe(true);
    expect(door(fresh, [DOOR_ALONE])).toBe(true);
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
