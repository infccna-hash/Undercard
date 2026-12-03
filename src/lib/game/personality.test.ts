import { describe, expect, it } from "vitest";
import { personalityOf } from "./personality";

describe("fighting personality", () => {
  it("needs enough fights to say anything", () => {
    expect(personalityOf({ strike: 5 })).toBeNull();
  });
  it("reads a habit against a typical spread", () => {
    const p = personalityOf({ block: 20, parry: 6, strike: 10, advance: 8, heavy: 2 })!;
    expect(p.archetype).toBe("counter");
    expect(p.favourites[0]).toEqual({ action: "block", share: 20 / 46 });
    expect(p.aggression).toBeLessThan(0.3);
    expect(personalityOf({ heavy: 10, charge: 5, strike: 10, advance: 10 })!.archetype).toBe("power");
    expect(personalityOf({ strike: 9, advance: 7, block: 6, heavy: 3, retreat: 3, grapple: 2, feint: 1 })!.archetype).toBe("allrounder");
  });
});
