import { describe, expect, it } from "vitest";
import { newBoard, type Board, type Fighter } from "./ring";
import { coachTip } from "./coach";
import { healingTimes, RULES } from "./engine";
import { LOCALES, translate, dirOf } from "@/lib/i18n/dict";
import { narrateIn } from "@/lib/i18n/narrate";

function at(aPos: number, bPos: number, a: Partial<Fighter> = {}, b: Partial<Fighter> = {}): Board {
  const bd = newBoard(100, 100);
  return { ...bd, a: { ...bd.a, pos: aPos, ...a }, b: { ...bd.b, pos: bPos, ...b }, turn: 5 };
}

describe("the coach", () => {
  it("points at the most urgent thing on the board", () => {
    expect(coachTip(newBoard(100, 100), "a")).toBe("coach.start");
    expect(coachTip(at(2, 3, {}, { guard: true }), "a")).toBe("coach.guardClose");
    expect(coachTip(at(2, 4, {}, { guard: true }), "a")).toBe("coach.guardFar");
    expect(coachTip(at(2, 3, { counter: true }, { guard: true }), "a")).toBe("coach.counter");
    expect(coachTip(at(2, 3, {}, { open: true }), "a")).toBe("coach.open");
    expect(coachTip(at(5, 6), "a")).toBe("coach.theyRopes");
    expect(coachTip(at(0, 1), "a")).toBe("coach.meRopes");
    expect(coachTip(at(2, 4, { stamina: 1 }), "a")).toBe("coach.tired");
    expect(coachTip(at(2, 3), "a")).toBe("coach.close");
    // A learner has no Surge button yet, so the coach never points at it.
    expect(coachTip(at(2, 3, { momentum: 99 }), "a")).toBe("coach.surge");
    expect(coachTip(at(2, 3, { momentum: 99 }), "a", true)).not.toBe("coach.surge");
  });
});

describe("bruise timer", () => {
  it("counts down to the next heal and the last one", () => {
    const now = Date.parse("2026-12-03T12:00:00Z");
    const step = RULES.bruiseHealHours * 3_600_000;
    expect(healingTimes(0, new Date(now), now)).toBeNull();
    const t = healingTimes(3, new Date(now - 2 * 3_600_000), now)!;
    expect(t.left).toBe(3);
    expect(t.nextMs).toBe(step - 2 * 3_600_000);
    expect(t.allMs).toBe(t.nextMs + 2 * step);
    expect(healingTimes(2, new Date(now - 2 * step - 1), now)).toBeNull();
  });
});

describe("languages", () => {
  it("every language fills placeholders, and Arabic reads right to left", () => {
    for (const l of LOCALES) expect(translate(l, "plan.threat", { name: "Ali", n: 12, plan: "x" })).toContain("12");
    expect(dirOf("ar")).toBe("rtl");
    expect(dirOf("fr")).toBe("ltr");
    expect(translate("fr", "nav.fighters")).toBe("Combattants");
  });
  it("narrates a hit in each language", () => {
    const step = { action: "strike" as const, damage: 8, tags: [] };
    expect(narrateIn((k, v) => translate("en", k, v), step, "Ali", "Sam")).toBe("Ali lands a clean strike.");
    expect(narrateIn((k, v) => translate("fr", k, v), step, "Ali", "Sam")).toBe("Ali place un direct net.");
    expect(narrateIn((k, v) => translate("ar", k, v), step, "علي", "سام")).toContain("علي");
  });
});
