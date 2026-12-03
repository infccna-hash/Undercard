import { describe, expect, it } from "vitest";
import { exchangePlanProblem, playBlindTurn, playExchange } from "./exchange";
import { newBoard, type Board } from "./ring";

const at = (pa: number, pb: number, toMove: "a" | "b" = "a", turn = 3): Board => {
  const b = newBoard(140, 140);
  return { ...b, turn, toMove, a: { ...b.a, pos: pa }, b: { ...b.b, pos: pb } };
};

describe("mind games (simultaneous turns)", () => {
  it("the initiative plays first; the other's blind plan swings at air when it no longer reaches", () => {
    // a steps back out of reach; b had planned to step in and strike, but strike from 3 away misses... b steps in to 2, strike reaches 2.
    const r = playExchange(at(2, 3), { a: ["retreat", "retreat"], b: ["heavy", "grapple"] }, { a: [], b: [] });
    expect(r.first).toBe("a");
    expect(r.steps.map((s) => s.side)).toEqual(["a", "a", "b", "b"]);
    expect(r.steps.slice(2).every((s) => s.tags.some((t) => t.kind === "whiff"))).toBe(true);
    expect(r.after.a.hp).toBe(140);
    expect(r.after.b.stamina).toBe(10); // swings at air cost nothing
    expect(r.turnOf).toEqual([3, 3, 4, 4]);
  });

  it("the initiative swaps every exchange", () => {
    const r = playExchange(at(2, 3), { a: ["block"], b: ["block"] }, { a: [], b: [] });
    expect(r.after.toMove).toBe("b");
    expect(r.after.turn).toBe(5);
    const r2 = playExchange(r.after, { a: ["block"], b: ["block"] }, { a: [], b: [] });
    expect(r2.first).toBe("b");
    expect(r2.after.toMove).toBe("a");
  });

  it("a knockout by the first mover ends it before the second plays", () => {
    const b = at(2, 3);
    const r = playExchange({ ...b, b: { ...b.b, hp: 5 } }, { a: ["strike"], b: ["heavy", "heavy"] }, { a: [], b: [] });
    expect(r.outcome).toMatchObject({ over: true, winner: "a" });
    expect(r.steps.every((s) => s.side === "a")).toBe(true);
  });

  it("locking in: the initiative's plan must work from here; the other side's only needs to be theirs to make", () => {
    const b = at(1, 5);
    expect(exchangePlanProblem(b, "a", ["strike"], { a: [], b: [] })).toBe("reach");
    expect(exchangePlanProblem(b, "b", ["strike"], { a: [], b: [] })).toBeNull();
    expect(exchangePlanProblem(b, "b", ["long_jab"], { a: [], b: [] })).toBe("not_your_style");
    expect(exchangePlanProblem(b, "a", ["surge", "strike"], { a: [], b: [] })).toMatch(/surge/i);
    expect(playBlindTurn({ ...b, toMove: "b" }, ["strike", "advance"]).steps.map((s) => s.tags.some((t) => t.kind === "whiff"))).toEqual([true, false]);
  });
});
