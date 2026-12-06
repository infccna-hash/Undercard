import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import { closeReport, recentActions, reportsFor } from "@/lib/game/moderation";
import { report } from "@/lib/game/safety";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
});

describe("moderation", () => {
  it("nobody is a moderator until it's set by hand", async () => {
    const me = await makeFighter(h, "plain");
    expect(me.moderator).toBe(false);
  });

  it("moderators read open reports without the reporter, close them once, and it's logged", async () => {
    const mod = await makeFighter(h, "mod", { moderator: true });
    const reporter = await makeFighter(h, "reporter");
    const subject = await makeFighter(h, "subject");
    expect((await report(reporter, subject.id, "vow", "rude vow")).ok).toBe(true);
    const open = await reportsFor(mod);
    expect(open).toHaveLength(1);
    expect(open[0]).not.toHaveProperty("reporter_id");
    expect((await closeReport(mod, open[0].id, "reviewed", "warned them")).ok).toBe(true);
    expect((await closeReport(mod, open[0].id, "dismissed")).ok).toBe(false);
    expect(await reportsFor(mod)).toHaveLength(0);
    const log = await recentActions(mod);
    expect(log[0]).toMatchObject({ moderator_id: mod.id, action: "report_reviewed", target_kind: "report", note: "warned them" });
  });

  it("everyone else gets nothing and can't close anything", async () => {
    const reporter = await makeFighter(h, "reporter2");
    const subject = await makeFighter(h, "subject2");
    await report(reporter, subject.id, "other", "x");
    expect(await reportsFor(subject)).toEqual([]);
    const [r] = await h.sql<{ id: string }>(`select id from reports`);
    expect((await closeReport(subject, r.id, "dismissed")).ok).toBe(false);
    expect(await recentActions(subject)).toEqual([]);
  });

  it("the log is closed to signed-in players", async () => {
    const me = await makeFighter(h, "peeker");
    const res = await h.as(me.id).from("mod_actions").select("*");
    expect(res.error !== null || (res.data as unknown[]).length === 0).toBe(true);
    const ins = await h.as(me.id).from("mod_actions").insert({ moderator_id: me.id, action: "muted", target_kind: "profile", target_id: me.id });
    expect(ins.error).not.toBeNull();
  });
});
