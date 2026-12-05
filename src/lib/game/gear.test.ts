/**
 * Gear: weapons and dirty tricks. Each is an edge that unlocks one action, so a
 * fighter without it can't use it, and every effect is exact and visible.
 */
import { describe, expect, it } from "vitest";
import { BLEED, actionsThisTurn, applyAction, beginTurn, legalPlans, newBoard, playTurn, whyNot, type Board, type Edge } from "./ring";

/** A position with the two fighters `d` squares apart, a to move, past turn 1. */
function at(d: number, mod: (b: Board) => void = () => {}): Board {
  const b = newBoard(140, 140);
  b.turn = 3;
  b.a.pos = 2;
  b.b.pos = 2 + d;
  mod(b);
  return b;
}

describe("gear is locked to whoever brought it", () => {
  it("no knife, no stab; no stick, no swing; no sand, no sand", () => {
    expect(whyNot(at(1), "stab")).toBe("not_equipped");
    expect(whyNot(at(2), "swing")).toBe("not_equipped");
    expect(whyNot(at(2), "sand")).toBe("not_equipped");
    expect(whyNot(at(1), "stab", ["knife"])).toBeNull();
    expect(whyNot(at(2), "swing", ["stick"])).toBeNull();
    expect(whyNot(at(2), "sand", ["sand_pocket"])).toBeNull();
  });

  it("a fighter without gear sees exactly the plans they saw before gear existed", () => {
    const plans = legalPlans(at(1)).flat();
    expect(plans.some((a) => a === "stab" || a === "swing" || a === "sand")).toBe(false);
  });
});

describe("knife", () => {
  const knife: Edge[] = ["knife"];

  it("a clean stab cuts: 2 a turn for three of their turns, and it can't knock anyone out", () => {
    let b = playTurn(at(1), ["stab"], knife).after; // now b to move
    expect(b.b.bleed).toBe(BLEED.turns);
    const hp0 = b.b.hp;
    b = beginTurn(b);
    expect(b.b.hp).toBe(hp0 - BLEED.damage);
    expect(b.b.bleed).toBe(BLEED.turns - 1);

    const low = at(1, (x) => { x.b.hp = 2; x.b.bleed = 3; x.toMove = "b"; });
    expect(beginTurn(low).b.hp).toBe(1);
  });

  it("covering up stops the bleeding", () => {
    let b = playTurn(at(1), ["stab"], knife).after;
    b = playTurn(b, ["block"]).after;
    expect(b.b.bleed).toBe(0);
  });

  it("into a guard it's a poke: 1 damage and no cut", () => {
    const b = playTurn(at(1, (x) => { x.b.guard = true; }), ["stab"], knife).after;
    expect(b.b.hp).toBe(139);
    expect(b.b.bleed).toBe(0);
  });

  it("a second cut restarts the clock; cuts don't stack", () => {
    const b = playTurn(at(1, (x) => { x.b.bleed = 1; }), ["stab"], knife).after;
    expect(b.b.bleed).toBe(BLEED.turns);
  });
});

describe("stick", () => {
  const stick: Edge[] = ["stick"];

  it("needs exactly two squares: never up close, no reach over a jab, never while tied up", () => {
    expect(whyNot(at(1), "swing", stick)).toBe("too_close");
    expect(whyNot(at(3), "swing", stick)).toBe("reach");
    expect(whyNot(at(2), "swing", stick)).toBeNull();
    expect(whyNot(at(2, (x) => { x.a.tied = true; }), "swing", stick)).toBe("tied");
  });

  it("once a turn, and it leaves you open until your next turn", () => {
    const s = applyAction(beginTurn(at(2)), "swing", stick);
    expect(s.after.a.open).toBe(true);
    expect(whyNot(s.after, "swing", stick, ["swing"])).toBe("once_a_turn");
  });

  it("hits for 9 clean, 3 into a guard", () => {
    expect(applyAction(beginTurn(at(2)), "swing", stick).damage).toBe(9);
    expect(applyAction(beginTurn(at(2, (x) => { x.b.guard = true; })), "swing", stick).damage).toBe(3);
  });
});

describe("sand", () => {
  const sand: Edge[] = ["sand_pocket"];

  it("through the guard: their next turn has one action, then their eyes clear", () => {
    let b = playTurn(at(2, (x) => { x.b.guard = true; }), ["sand"], sand).after;
    expect(b.b.blind).toBe(true);
    expect(actionsThisTurn(b)).toBe(1);
    expect(legalPlans(b).every((p) => p.filter((a) => a !== "surge").length === 1)).toBe(true);
    b = playTurn(b, ["advance"]).after;
    expect(b.b.blind).toBe(false);
  });

  it("is never wasted on a turn that already had one action: the target's next turn is always a full one", () => {
    // Turn 1 belongs to the opener, so nobody can be blinded before it. Sand on
    // turn 1 lands on the other fighter's first turn (turn 2), which has two.
    const opener = newBoard(140, 140);
    opener.a.pos = 2; opener.b.pos = 4; // close enough to reach on turn 1, for the test
    const afterTurn1 = playTurn(opener, ["sand"], sand).after;
    expect(afterTurn1.turn).toBe(2);
    expect(afterTurn1.toMove).toBe("b");
    expect(actionsThisTurn({ ...afterTurn1, b: { ...afterTurn1.b, blind: false } })).toBe(2); // what it would have been
    expect(actionsThisTurn(afterTurn1)).toBe(1); // what the sand made it
    // and from the real starting squares it can't be thrown on turn 1 at all
    expect(whyNot(newBoard(140, 140), "sand", sand)).toBe("reach");
  });

  it("once a fight", () => {
    const b = at(2, (x) => { x.a.sandUsed = true; });
    expect(whyNot(b, "sand", sand)).toBe("used");
  });

  it("is the same every time: no randomness anywhere", () => {
    const run = () => JSON.stringify(playTurn(at(2), ["sand", "advance"], sand).after);
    expect(run()).toBe(run());
  });
});
