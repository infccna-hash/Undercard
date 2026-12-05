/**
 * The AI must see the states gear leaves behind, or every gear number measures
 * an AI that is blind to gear. evaluate() counts a running bleed as health
 * already lost, a blinded turn as a lost attack, and unused sand like an unset trap.
 */
import { describe, expect, it } from "vitest";
import { BLEED, newBoard, playTurn, type Board } from "./ring";
import { evaluate } from "./ring-ai";

function board(mod: (b: Board) => void = () => {}): Board {
  const b = newBoard(140, 140);
  b.turn = 6;
  b.a.pos = 2;
  b.b.pos = 4;
  mod(b);
  return b;
}

describe("bleed in evaluate()", () => {
  it("is exactly the health it will take: three ticks weigh the same as 6 health gone", () => {
    const bleeding = board((b) => { b.b.bleed = BLEED.turns; });
    const hurt = board((b) => { b.b.hp -= BLEED.turns * BLEED.damage; });
    expect(evaluate(bleeding, "a")).toBeCloseTo(evaluate(hurt, "a"), 10);
    expect(evaluate(bleeding, "b")).toBeCloseTo(evaluate(hurt, "b"), 10);
    expect(evaluate(bleeding, "a")).toBeGreaterThan(evaluate(board(), "a"));
  });

  it("never counts a bleed past 1 health: it can't knock anyone out", () => {
    const low = board((b) => { b.b.hp = 3; b.b.bleed = BLEED.turns; });
    const atOne = board((b) => { b.b.hp = 1; });
    expect(evaluate(low, "a")).toBeCloseTo(evaluate(atOne, "a"), 10);
  });

  it("covering up is valued through the state: a block clears the bleed, and the board says so", () => {
    const b = board((x) => { x.toMove = "b"; x.b.bleed = BLEED.turns; });
    const blocked = playTurn(b, ["block"], [], []).after;
    expect(blocked.b.bleed).toBe(0);
    expect(evaluate(blocked, "b")).toBeGreaterThan(evaluate(b, "b"));
  });
});

describe("blind and sand in evaluate()", () => {
  it("a blinded opponent is worth a lost attack to me, and the reverse", () => {
    expect(evaluate(board((b) => { b.b.blind = true; }), "a") - evaluate(board(), "a")).toBeCloseTo(6, 10);
    expect(evaluate(board((b) => { b.a.blind = true; }), "a") - evaluate(board(), "a")).toBeCloseTo(-6, 10);
  });

  it("sand still in the pocket counts like a trap not yet set", () => {
    expect(evaluate(board((b) => { b.b.sandUsed = true; }), "a") - evaluate(board(), "a")).toBeCloseTo(1, 10);
  });

  it("with no gear on the board, evaluate() is what it was before gear", () => {
    const b = board((x) => { x.a.hp = 90; x.b.hp = 110; x.a.stamina = 4; });
    const raw = ((90 / 140) - (110 / 140)) * 100 + (4 - 10) * 1.6;
    expect(evaluate(b, "a")).toBeCloseTo(raw, 10);
  });
});
