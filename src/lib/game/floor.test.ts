import { describe, expect, it } from "vitest";
import { healthGap, isWalkout, ringsideOrder, walkerOf } from "@/lib/game/floor";

const f = (id: string, a: number, b: number, extra: Partial<{ quick: boolean; last_action_at: string }> = {}) => ({
  id, a_hp: a, a_max_hp: 100, b_hp: b, b_max_hp: 100, quick: false, last_action_at: "2026-12-06T10:00:00Z", ...extra,
});

describe("the Floor", () => {
  it("measures the gap between the two health bars", () => {
    expect(healthGap(f("x", 50, 50))).toBe(0);
    expect(healthGap(f("x", 100, 0))).toBe(1);
    expect(healthGap({ a_hp: null, a_max_hp: null, b_hp: null, b_max_hp: null })).toBe(0); // not started: level
    expect(healthGap({ a_hp: 40, a_max_hp: 80, b_hp: 60, b_max_hp: 60 })).toBeCloseTo(0.5);
  });

  it("puts close fights first, then quick ones, then the latest", () => {
    const order = ringsideOrder([
      f("blowout", 90, 10),
      f("close-old", 50, 52, { last_action_at: "2026-12-06T09:00:00Z" }),
      f("close-new", 50, 53),
      f("close-quick", 60, 58, { quick: true, last_action_at: "2026-12-06T08:00:00Z" }),
    ]).map((x) => x.id);
    expect(order).toEqual(["close-quick", "close-new", "close-old", "blowout"]);
  });

  it("knows a walkout and who walked", () => {
    const base = { status: "finished" as const, end_reason: "forfeit" as const, mode: "live" as const };
    expect(isWalkout(base)).toBe(true);
    expect(isWalkout({ ...base, mode: "house" })).toBe(false);
    expect(isWalkout({ ...base, end_reason: "knockout" })).toBe(false);
    expect(walkerOf({ winner_id: "a", challenger_id: "a", opponent_id: "b" })).toBe("b");
    expect(walkerOf({ winner_id: null, challenger_id: "a", opponent_id: "b" })).toBeNull();
  });
});
