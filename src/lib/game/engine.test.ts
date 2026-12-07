import { describe, expect, it } from "vitest";
import {
  MOVES,
  RULES,
  RULE_KEYS,
  SKILLS,
  SKILL_INFO,
  WEEKLY_RULES,
  addBruises,
  edgesFor,
  eloDelta,
  freshFighter,
  healBruises,
  isMove,
  loadout,
  maxHpFor,
  ruleForWeek,
  OLD_RULE_ROTATION,
} from "./engine";

describe("progression", () => {
  it("bruises lower max hp down to a floor", () => {
    expect(maxHpFor(0)).toBe(140);
    expect(maxHpFor(5)).toBe(110);
    expect(maxHpFor(99)).toBe(RULES.minMaxHp);
  });
  it("bruises heal over time and cap", () => {
    expect(healBruises(4, RULES.bruiseHealHours * 2 + 1)).toBe(2);
    expect(healBruises(1, 1000)).toBe(0);
    expect(addBruises(9, 2)).toBe(RULES.maxBruises);
  });
  it("elo is zero-sum between equals and favours upsets", () => {
    expect(eloDelta(1000, 1000, 1)).toBe(16);
    expect(eloDelta(1000, 1000, 0)).toBe(-16);
    expect(eloDelta(900, 1200, 1)).toBeGreaterThan(eloDelta(1200, 900, 1));
  });
  it("a fresh fighter has full stamina", () => {
    expect(freshFighter(0).stamina).toBe(RULES.maxStamina);
  });
});

describe("skills and rules", () => {
  it("thick skin ignores the first bruise and never lifts you above full health", () => {
    expect(freshFighter(0, ["thick_skin"]).maxHp).toBe(RULES.baseHp);
    expect(freshFighter(1, ["thick_skin"]).maxHp).toBe(RULES.baseHp);
    expect(freshFighter(5, ["thick_skin"]).maxHp).toBe(116);
    expect(freshFighter(5).maxHp).toBe(110);
  });
  it("loadout keeps known skills, no repeats, at most two", () => {
    expect(loadout(["iron_guard", "iron_guard", "nonsense", "slippery", "finisher"])).toEqual(["iron_guard", "slippery"]);
  });
  it("every skill is described and taught by someone", () => {
    for (const s of SKILLS) expect(SKILL_INFO[s].teacher).toBeTruthy();
  });
  it("edges are your skills plus the week's twist, never 'standard'", () => {
    expect(edgesFor(["slippery"], "standard")).toEqual(["slippery"]);
    expect(edgesFor(["slippery"], "second_wind")).toEqual(["slippery", "second_wind"]);
    expect(edgesFor([], "nonsense")).toEqual([]);
  });
  it("the weekly rotation is retired: every week is standard, the old twists stay defined", () => {
    for (let w = 0; w < 8; w++) expect(ruleForWeek(new Date(Date.UTC(2026, 0, 5 + 7 * w)).toISOString().slice(0, 10))).toBe("standard");
    expect([...OLD_RULE_ROTATION].sort()).toEqual([...RULE_KEYS].sort());
    expect(Object.keys(WEEKLY_RULES)).toHaveLength(8);
  });
  it("knows its actions", () => {
    expect(MOVES).toContain("advance");
    expect(isMove("shove")).toBe(true);
    expect(isMove("stumble")).toBe(false);
  });
});
