import { describe, expect, it } from "vitest";
import {
  RING,
  actionsThisTurn,
  applyAction,
  beginTurn,
  costOf,
  counterShareOf,
  legalActions,
  legalPlans,
  namedComboFor,
  newBoard,
  outcomeOf,
  playTurn,
  regenOf,
  whyNot,
  type Board,
  type Fighter,
} from "./ring";

/** A board with both fighters placed and tweaked, `toMove` to act on turn 5 (two actions). */
function at(aPos: number, bPos: number, a: Partial<Fighter> = {}, b: Partial<Fighter> = {}, toMove: "a" | "b" = "a"): Board {
  const bd = newBoard(100, 100);
  return { ...bd, a: { ...bd.a, pos: aPos, ...a }, b: { ...bd.b, pos: bPos, ...b }, toMove, turn: 5 };
}

describe("the board", () => {
  it("starts four squares apart, challenger to move with one action", () => {
    const b = newBoard(100, 92);
    expect([b.a.pos, b.b.pos]).toEqual([RING.startA, RING.startB]);
    expect(b.toMove).toBe("a");
    expect(actionsThisTurn(b)).toBe(1);
    expect(actionsThisTurn({ ...b, turn: 2 })).toBe(2);
    expect(b.b.maxHp).toBe(92);
  });

  it("is deterministic: the same plan from the same board gives the same result", () => {
    const b = at(2, 3);
    expect(playTurn(b, ["grapple", "heavy"])).toEqual(playTurn(b, ["grapple", "heavy"]));
  });

  it("never mutates the board it's given", () => {
    const b = at(2, 3);
    const copy = JSON.parse(JSON.stringify(b));
    playTurn(b, ["grapple", "heavy"]);
    expect(b).toEqual(copy);
  });
});

describe("reach and footwork", () => {
  it("strike and feint reach two squares; heavy, grapple and shove need one", () => {
    const two = beginTurn(at(2, 4));
    expect(whyNot(two, "strike")).toBeNull();
    expect(whyNot(two, "feint")).toBeNull();
    expect(whyNot(two, "heavy")).toBe("reach");
    expect(whyNot(two, "grapple")).toBe("reach");
    expect(whyNot(two, "shove")).toBe("reach");
    expect(whyNot(beginTurn(at(1, 4)), "strike")).toBe("reach");
  });

  it("you can't step into them, or back off the ropes", () => {
    expect(whyNot(beginTurn(at(2, 3)), "advance")).toBe("blocked_square");
    expect(whyNot(beginTurn(at(0, 2)), "retreat")).toBe("ropes");
    expect(whyNot(beginTurn(at(6, 4, {}, {})), "retreat")).toBe("ropes");
  });

  it("stepping moves you one square towards or away from them, whichever side you're on", () => {
    expect(applyAction(beginTurn(at(2, 5)), "advance").after.a.pos).toBe(3);
    expect(applyAction(beginTurn(at(5, 2)), "advance").after.a.pos).toBe(4);
    expect(applyAction(beginTurn(at(2, 5)), "retreat").after.a.pos).toBe(1);
  });

  it("a shove pushes them a square back and drops their guard, but not off the ropes", () => {
    const s = applyAction(beginTurn(at(3, 4, {}, { guard: true })), "shove");
    expect(s.after.b.pos).toBe(5);
    expect(s.after.b.guard).toBe(false);
    expect(whyNot(beginTurn(at(5, 6)), "shove")).toBe("pinned");
  });
});

describe("hits", () => {
  it("each hit deals its listed damage and costs its listed stamina", () => {
    const s = applyAction(beginTurn(at(2, 3, { stamina: 6 })), "heavy");
    expect(s.damage).toBe(20);
    expect(s.after.b.hp).toBe(80);
    expect(s.after.a.stamina).toBe(6 + RING.regen - 4);
  });

  it("a guard takes most of a strike and a heavy, and a heavy into a guard hands them a counter", () => {
    const g = beginTurn(at(2, 3, {}, { guard: true }));
    expect(applyAction(g, "strike").damage).toBe(2);
    const h = applyAction(g, "heavy");
    expect(h.damage).toBe(4);
    expect(h.after.b.counter).toBe(true);
    expect(h.tags.map((t) => t.kind)).toContain("counter_ready");
  });

  it("a grapple goes through the guard, breaks it and ties them up", () => {
    const s = applyAction(beginTurn(at(2, 3, {}, { guard: true })), "grapple");
    expect(s.damage).toBe(7);
    expect(s.after.b.guard).toBe(false);
    expect(s.after.b.tied).toBe(true);
  });

  it("a tied-up fighter can't step back on their next turn, and it wears off after", () => {
    const t1 = playTurn(at(1, 2), ["grapple"]);
    expect(whyNot(beginTurn(t1.after), "retreat")).toBe("tied");
    const t2 = playTurn(t1.after, ["block"]);
    expect(t2.after.b.tied).toBe(false);
  });

  it("a feint only works on a guard: it drops it and costs them 2 stamina", () => {
    const s = applyAction(beginTurn(at(2, 4, {}, { guard: true, stamina: 7 })), "feint");
    expect(s.after.b.guard).toBe(false);
    expect(s.after.b.stamina).toBe(5);
    expect(applyAction(beginTurn(at(2, 4)), "feint").tags.map((t) => t.kind)).toEqual(["whiff"]);
  });

  it("the ropes add 4, the second hit of a turn adds 3", () => {
    const t = playTurn(at(4, 5, {}, {}), ["shove", "strike"]); // pushes them onto the ropes, then a strike at range 2
    expect(t.steps[1].damage).toBe(8 + RING.ropesBonus);
    const two = playTurn(at(2, 3), ["strike", "strike"]);
    expect(two.steps.map((s) => s.damage)).toEqual([8, 8 + RING.flowBonus]);
  });

  it("a heavy leaves you open: the next hit on you lands +6, once", () => {
    const t1 = playTurn(at(2, 3), ["heavy"]);
    expect(t1.after.a.open).toBe(true);
    const t2 = playTurn(t1.after, ["strike", "strike"]);
    expect(t2.steps.map((s) => s.damage)).toEqual([8 + RING.openBonus, 8 + RING.flowBonus]);
  });

  it("a counter makes your next landed hit 50% harder, then it's spent", () => {
    const t1 = playTurn(at(2, 3, {}, { guard: true }), ["heavy"]);
    const t2 = playTurn(t1.after, ["strike"]);
    expect(t2.steps[0].damage).toBe(Math.floor((8 + RING.openBonus) * 1.5));
    expect(t2.after.b.counter).toBe(false);
  });

  it("an unused counter is gone at the end of your turn", () => {
    const t1 = playTurn(at(2, 3, {}, { guard: true }), ["heavy"]);
    const t2 = playTurn(t1.after, ["retreat"]);
    expect(t2.after.b.counter).toBe(false);
  });

  it("one heavy a turn", () => {
    const s = applyAction(beginTurn(at(2, 3)), "heavy");
    expect(whyNot(s.after, "heavy", [], ["heavy"])).toBe("no_heavy_twice");
  });
});

describe("turns", () => {
  it("guard and breathe end your turn", () => {
    const b = beginTurn(at(2, 4));
    expect(whyNot(b, "strike", [], ["block"])).toBe("turn_over");
    expect(legalPlans(at(2, 4)).filter((p) => p[0] === "rest").every((p) => p.length === 1)).toBe(true);
  });

  it("stamina comes back at the start of your turn, capped", () => {
    const b = at(2, 4, { stamina: 3 });
    expect(beginTurn(b).a.stamina).toBe(3 + RING.regen);
    expect(beginTurn(at(2, 4, { stamina: 10 })).a.stamina).toBe(RING.maxStamina);
  });

  it("your guard lasts through their turn and drops when yours starts", () => {
    const t1 = playTurn(at(2, 4), ["block"]);
    expect(t1.after.a.guard).toBe(true);
    const t2 = playTurn(t1.after, ["strike"]);
    expect(t2.steps[0].damage).toBe(2);
    expect(beginTurn(t2.after).a.guard).toBe(false);
  });

  it("you can't spend stamina you don't have", () => {
    expect(whyNot(beginTurn(at(2, 3, { stamina: 1 })), "heavy")).toBe("stamina");
    expect(legalActions(beginTurn(at(2, 3, { stamina: 0 }))).includes("heavy")).toBe(false);
  });

  it("illegal plans throw rather than half-play", () => {
    expect(() => playTurn(at(1, 5), ["heavy"])).toThrow();
    expect(() => playTurn(at(2, 3), ["block", "strike"])).toThrow();
  });

  it("a knockout ends the turn and the fight", () => {
    const t = playTurn(at(2, 3, {}, { hp: 5 }), ["strike", "strike"]);
    expect(t.steps).toHaveLength(1);
    expect(t.outcome).toEqual({ over: true, winner: "a", reason: "knockout" });
  });

  it("after the last turn the judges go on health share", () => {
    const b: Board = { ...at(1, 5, { hp: 50, maxHp: 80 }, { hp: 55, maxHp: 100 }), turn: RING.maxTurns };
    const t = playTurn(b, ["block"]);
    expect(t.outcome).toEqual({ over: true, winner: "a", reason: "decision" }); // 62.5% beats 55%
  });

  it("outcome waits until the fight's over", () => {
    expect(outcomeOf(newBoard(100, 100))).toEqual({ over: false });
  });
});

describe("named combos", () => {
  it("are your last three non-movement actions, across turns, ending on a hit that lands", () => {
    expect(namedComboFor(["strike", "strike", "heavy"])).toBe("one_two_bomb");
    expect(namedComboFor(["heavy", "strike", "strike"])).toBeNull();
    let b = at(2, 3);
    b = playTurn(b, ["strike", "strike"]).after;
    b = playTurn(b, ["block"]).after; // b guards
    b = { ...b, b: { ...b.b, guard: false } };
    const t = playTurn(b, ["heavy"]);
    expect(t.landed).toBe("one_two_bomb");
    expect(t.steps[0].damage).toBe(20 + RING.comboBonus);
  });

  it("don't land into a guard", () => {
    let b = at(2, 3);
    b = playTurn(b, ["strike", "strike"]).after;
    b = playTurn(b, ["block"]).after;
    expect(playTurn(b, ["heavy"]).landed).toBeNull();
  });
});

describe("skills are trade-offs", () => {
  it("quick jab: cheaper and lighter", () => {
    expect(costOf("strike", ["quick_jab"])).toBe(1);
    expect(applyAction(beginTurn(at(2, 3), ["quick_jab"]), "strike", ["quick_jab"]).damage).toBe(6);
  });
  it("heavy hands and clinch master: harder and dearer", () => {
    expect(costOf("heavy", ["heavy_hands"])).toBe(5);
    expect(applyAction(beginTurn(at(2, 3)), "heavy", ["heavy_hands"]).damage).toBe(24);
    expect(costOf("grapple", ["clinch_master"])).toBe(4);
    expect(applyAction(beginTurn(at(2, 3)), "grapple", ["clinch_master"]).damage).toBe(10);
  });
  it("iron guard: a tighter guard that no longer gives stamina back", () => {
    const g = beginTurn(at(2, 3, {}, { guard: true }));
    expect(applyAction(g, "heavy", [], ["iron_guard"]).damage).toBe(2);
    expect(applyAction(g, "strike", [], ["iron_guard"]).damage).toBe(0);
    const covered = applyAction(beginTurn(at(2, 4, { stamina: 5 })), "block", ["iron_guard"]);
    expect(covered.after.a.stamina).toBe(5 + RING.regen);
  });
  it("finisher: +4 at 30% or less, 1 less before that", () => {
    expect(applyAction(beginTurn(at(2, 3)), "strike", ["finisher"]).damage).toBe(7);
    expect(applyAction(beginTurn(at(2, 3, {}, { hp: 30 })), "strike", ["finisher"]).damage).toBe(12);
  });
  it("slippery and ring general", () => {
    expect(costOf("retreat", ["slippery"])).toBe(0);
    expect(counterShareOf(["ring_general"])).toBe(1);
  });
});

describe("weekly rules", () => {
  it("each changes one number", () => {
    expect(costOf("grapple", ["cheap_grapple"])).toBe(2);
    expect(costOf("feint", ["cheap_feint"])).toBe(0);
    expect(regenOf(["second_wind"])).toBe(3);
    expect(counterShareOf(["counter_week"])).toBe(1);
    expect(counterShareOf(["ring_general", "counter_week"])).toBe(1.5);
    const g = beginTurn(at(2, 3, {}, { guard: true }));
    expect(applyAction(g, "heavy", [], ["iron_week"]).damage).toBe(2);
    expect(playTurn(at(4, 5), ["shove", "strike"], ["ropes_week"]).steps[1].damage).toBe(8 + 2 * RING.ropesBonus);
    expect(costOf("retreat", ["footwork_week"])).toBe(0);
  });
});
