/**
 * Audit: access control under Supabase's real default grants.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import { RedirectSignal } from "@/test/setup";
import * as svc from "@/lib/game/fight-service";
import type { Profile } from "@/lib/types";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { signInWithPassword: async () => ({ error: null }) },
  }),
}));

let h: Harness;
let a: Profile;
let b: Profile;

beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
  a = await makeFighter(h, "alpha");
  b = await makeFighter(h, "bravo");
});

const TABLES = [
  "profiles", "chapters", "chapter_members", "chapter_invites", "fights",
  "fight_moves", "fight_rounds", "assignments", "assignment_completions",
  "events", "notifications", "push_subscriptions", "fight_taunts", "grudges", "chapter_wars",
  "war_points", "predictions", "mentorships", "season_awards", "lore_unlocks", "chronicle",
  // social layer
  "business_runs", "marks", "mark_answers", "mod_actions", "messages", "message_reports", "chapter_mutes",
  "contracts", "contract_events",
];

describe("VERIFIED RLS blocks every direct write, even with Supabase's table grants", () => {
  it("authenticated users cannot insert, update or delete in any table", async () => {
    const c = await svc.createChallenge(a, b.handle);
    await svc.acceptChallenge(b, c.fightId!);
    await svc.submitMove(a, c.fightId!, "advance");
    const me = h.as(a.id);
    for (const t of TABLES) {
      const before = await h.sql(`select count(*)::int as n from ${t}`);
      // a revoked grant ("permission denied") blocks the write as surely as RLS does
      const del = await h.run({ role: "authenticated", uid: a.id }, `delete from ${t}`).catch(() => ({ affectedRows: 0 }));
      expect(del.affectedRows ?? 0).toBe(0);
      const upd = await h.run({ role: "authenticated", uid: a.id }, `update ${t} set ${t === "profiles" ? "respect = 99999" : "ctid = ctid"}`).catch(() => ({ affectedRows: 0 }));
      expect(upd.affectedRows ?? 0).toBe(0);
      expect(await h.sql(`select count(*)::int as n from ${t}`)).toEqual(before);
    }
    await me.from("profiles").update({ respect: 99999 }).eq("id", a.id);
    expect((await h.sql<{ respect: number }>(`select respect from profiles where id = $1`, [a.id]))[0].respect).toBe(1000);
    const forged = await me.from("fight_rounds").insert({
      fight_id: c.fightId, round: 9, move_a: "heavy", move_b: "block", damage_to_a: 0, damage_to_b: 99,
      exchange: "a", narration: "x", a_hp: 100, b_hp: 0, a_stamina: 0, b_stamina: 0,
    });
    expect(forged.error).not.toBeNull();
  });
});

describe("VERIFIED information: the board is open, raw move rows stay private", () => {
  it("both fighters read the same board the moment a move lands; fight_moves rows stay own-only", async () => {
    const c = await svc.createChallenge(a, b.handle);
    await svc.acceptChallenge(b, c.fightId!);
    await svc.submitMove(a, c.fightId!, "advance");
    const boardForB = (await h.as(b.id).from("fights").select("board").eq("id", c.fightId!).maybeSingle()).data as { board: { a: { pos: number }; toMove: string } };
    expect(boardForB.board.a.pos).toBe(2);
    expect(boardForB.board.toMove).toBe("b");
    const seenByB = await h.as(b.id).from("fight_moves").select("*").eq("fight_id", c.fightId!);
    expect(seenByB.data).toEqual([]);
    const seenByA = await h.as(a.id).from("fight_moves").select("*").eq("fight_id", c.fightId!);
    expect((seenByA.data as unknown[]).length).toBe(1);
  });

  it("realtime publishes fights, fight_rounds, the crowd, the (RLS-scoped) inbox and locker rooms, never fight_moves or traps", async () => {
    const rows = await h.sql<{ tablename: string }>(
      `select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1`,
    );
    expect(rows.map((r) => r.tablename)).toEqual(["fight_reactions", "fight_rounds", "fights", "messages", "notifications"]);
  });

  it("each fighter's inbox is private", async () => {
    await h.sql(`insert into notifications (user_id, kind, title, dedupe) values ($1, 'x', 'for a', 'k1')`, [a.id]);
    expect((await h.as(b.id).from("notifications").select("*")).data).toEqual([]);
    expect(((await h.as(a.id).from("notifications").select("*")).data as unknown[]).length).toBe(1);
  });

  it("invite codes are readable only by members", async () => {
    await h.sql(`insert into chapters (id, name, slug, leader_id) values ('11111111-1111-4111-8111-111111111111','Basement','basement',$1)`, [a.id]);
    await h.sql(`insert into chapter_members (chapter_id, user_id, role) values ('11111111-1111-4111-8111-111111111111',$1,'leader')`, [a.id]);
    await h.sql(`insert into chapter_invites (chapter_id, code) values ('11111111-1111-4111-8111-111111111111','secretcode')`);
    expect((await h.as(b.id).from("chapter_invites").select("*")).data).toEqual([]);
    expect(((await h.as(a.id).from("chapter_invites").select("*")).data as unknown[]).length).toBe(1);
  });
});

describe("UC-05 open redirect after sign-in", () => {
  it("REPRO: a backslash path passes safeNext and the browser resolves it off-site", async () => {
    const { signIn } = await import("@/app/actions/auth");
    const form = new FormData();
    form.set("email", "x@example.com");
    form.set("password", "password123");
    form.set("next", "/\\evil.example/login");
    let to = "";
    try {
      await signIn(null, form);
    } catch (e) {
      if (e instanceof RedirectSignal) to = e.to;
      else throw e;
    }
    expect(to).toBe("/\\evil.example/login");
    // How a browser resolves that Location header (WHATWG URL parser, same as Chrome/Firefox/Safari):
    expect(new URL(to, "https://undercard.example").host).toBe("evil.example");
  });
});

describe("UC-06 the database check script gave false assurance", () => {
  it("REPRO: scripts/check-migration.mjs does not reproduce Supabase's default function grants", async () => {
    const { readFileSync } = await import("node:fs");
    const script = readFileSync("scripts/check-migration.mjs", "utf8");
    expect(script).not.toMatch(/default privileges in schema public grant all on functions/);
    // and so its "A cannot call apply_fight_stats" check passed while UC-01 is exploitable.
    expect(script).toMatch(/A cannot call apply_fight_stats/);
  });
});
