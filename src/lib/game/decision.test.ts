/** Fights that go the distance: who still has turns, and how the result explains itself. */
import { describe, expect, it } from "vitest";
import { RING, turnsLeftFor } from "./engine";
import { decisionWhy } from "@/components/fight-hud";
import { translate } from "@/lib/i18n/dict";
import type { Fight, Profile } from "@/lib/types";

describe("turnsLeftFor", () => {
  it("P2 owns the last turn; P1's last one is the turn before", () => {
    expect(RING.maxTurns % 2).toBe(0);
    expect(turnsLeftFor(RING.maxTurns, "b", "b")).toBe(1);
    expect(turnsLeftFor(RING.maxTurns, "b", "a")).toBe(0);
    expect(turnsLeftFor(RING.maxTurns - 1, "a", "a")).toBe(1);
    expect(turnsLeftFor(RING.maxTurns - 1, "a", "b")).toBe(1);
    expect(turnsLeftFor(RING.maxTurns - 3, "a", "a")).toBe(2);
    expect(turnsLeftFor(1, "a", "a")).toBe(RING.maxTurns / 2);
  });
});

describe("decisionWhy", () => {
  const a = { id: "a", handle: "lgour", display_name: "Lgour" } as Profile;
  const b = { id: "b", handle: "coin_flip", display_name: "Coin Flip" } as Profile;
  const t = (k: "result.decisionWhy" | "result.drawWhy", v: Record<string, string | number>) => translate("en", k, v);
  const fight = (x: Partial<Fight>) => ({ status: "finished", end_reason: "decision", a_hp: 37, b_hp: 39, a_max_hp: 140, b_max_hp: 140, winner_id: "b", ...x }) as Fight;

  it("names the rule and both health totals", () => {
    expect(decisionWhy(fight({}), a, b, t)).toBe("No knockout after 15 turns each. Decided on health left: Lgour 37, Coin Flip 39.");
  });
  it("says so when it's a draw", () => {
    expect(decisionWhy(fight({ a_hp: 50, b_hp: 50, winner_id: null }), a, b, t)).toBe("No knockout after 15 turns each, and health left was level: 50 each.");
  });
  it("stays out of knockouts and unfinished fights", () => {
    expect(decisionWhy(fight({ end_reason: "knockout" }), a, b, t)).toBeNull();
    expect(decisionWhy(fight({ status: "active" }), a, b, t)).toBeNull();
  });
});
