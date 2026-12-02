import { describe, expect, it } from "vitest";
import {
  BEATS,
  MOVES,
  MOVE_INFO,
  RULES,
  addBruises,
  checkOutcome,
  eloDelta,
  freshFighter,
  healBruises,
  NAMED_COMBO_BONUS,
  comboCost,
  loadout,
  maxHpFor,
  namedComboFor,
  resolveRound,
  resolveTurn,
  type FighterState,
} from "./engine";

describe("move graph", () => {
  it("every move beats exactly two and loses to exactly two", () => {
    for (const m of MOVES) {
      expect(BEATS[m]).toHaveLength(2);
      const losesTo = MOVES.filter((o) => BEATS[o].includes(m));
      expect(losesTo).toHaveLength(2);
      // no move both beats and loses to the same opponent
      for (const o of BEATS[m]) expect(BEATS[o]).not.toContain(m);
    }
  });
});

describe("resolveRound", () => {
  const fresh = (): FighterState => freshFighter(0);

  it("winner deals its move's damage, loser deals none", () => {
    const r = resolveRound(fresh(), fresh(), "heavy", "block");
    expect(r.exchange).toBe("a");
    expect(r.damageToB).toBe(MOVE_INFO.heavy.damage);
    expect(r.damageToA).toBe(0);
    expect(r.after.b.hp).toBe(100 - MOVE_INFO.heavy.damage);
  });

  it("is symmetric", () => {
    for (const x of MOVES)
      for (const y of MOVES) {
        const r1 = resolveRound(fresh(), fresh(), x, y);
        const r2 = resolveRound(fresh(), fresh(), y, x);
        expect(r1.damageToA).toBe(r2.damageToB);
        expect(r1.damageToB).toBe(r2.damageToA);
      }
  });

  it("mirror strikes trade, mirror blocks are a standoff", () => {
    expect(resolveRound(fresh(), fresh(), "strike", "strike").exchange).toBe("trade");
    expect(resolveRound(fresh(), fresh(), "block", "block").exchange).toBe("standoff");
  });

  it("spends stamina then regenerates, capped at max", () => {
    const r = resolveRound(fresh(), fresh(), "heavy", "block");
    expect(r.after.a.stamina).toBe(100 - 25 + RULES.staminaRegen);
    expect(r.after.b.stamina).toBe(100); // 100 - 5 + 15 capped
  });

  it("an unaffordable move becomes a stumble and loses", () => {
    const tired: FighterState = { hp: 100, maxHp: 100, stamina: 5 };
    const r = resolveRound(tired, fresh(), "heavy", "block");
    expect(r.moveA).toBe("stumble");
    expect(r.exchange).toBe("b");
    expect(r.after.a.hp).toBe(100 - MOVE_INFO.block.damage);
    expect(r.after.a.stamina).toBe(5 + RULES.staminaRegen);
  });

  it("does not mutate inputs", () => {
    const a = fresh();
    const b = fresh();
    resolveRound(a, b, "heavy", "strike");
    expect(a).toEqual(fresh());
    expect(b).toEqual(fresh());
  });

  it("hp never goes below zero", () => {
    const low: FighterState = { hp: 3, maxHp: 100, stamina: 100 };
    expect(resolveRound(low, fresh(), "block", "heavy").after.a.hp).toBe(0);
  });
});

describe("checkOutcome", () => {
  const s = (hp: number, maxHp = 100): FighterState => ({ hp, maxHp, stamina: 50 });
  it("knockout", () => expect(checkOutcome(s(0), s(10), 3)).toEqual({ over: true, winner: "b", reason: "knockout" }));
  it("double knockout is a draw", () => expect(checkOutcome(s(0), s(0), 3)).toMatchObject({ winner: null }));
  it("continues mid-fight", () => expect(checkOutcome(s(50), s(50), 3)).toEqual({ over: false }));
  it("decision uses share of max hp", () => {
    // 50/76 (bruised) beats 60/100
    expect(checkOutcome(s(50, 76), s(60, 100), RULES.maxRounds)).toMatchObject({ winner: "a", reason: "decision" });
  });
});

describe("progression", () => {
  it("bruises lower max hp down to a floor", () => {
    expect(maxHpFor(0)).toBe(100);
    expect(maxHpFor(5)).toBe(80);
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
});

describe("skills", () => {
  const fresh = (): FighterState => freshFighter(0);
  it("damage skills add only when the move wins", () => {
    expect(resolveRound(fresh(), fresh(), "block", "strike", ["iron_guard"]).damageToB).toBe(9);
    expect(resolveRound(fresh(), fresh(), "heavy", "block", ["heavy_hands"]).damageToB).toBe(27);
    expect(resolveRound(fresh(), fresh(), "grapple", "feint", ["clinch_master"]).damageToB).toBe(17);
    expect(resolveRound(fresh(), fresh(), "strike", "grapple", ["quick_jab"]).damageToB).toBe(14);
    // a losing move gets nothing from its skill
    expect(resolveRound(fresh(), fresh(), "block", "heavy", ["iron_guard"]).damageToB).toBe(0);
  });
  it("slippery softens a feint that loses", () => {
    expect(resolveRound(fresh(), fresh(), "feint", "block", ["slippery"]).damageToA).toBe(2);
  });
  it("finisher adds 6 against a fighter at 30% or less", () => {
    const low: FighterState = { hp: 30, maxHp: 100, stamina: 100 };
    expect(resolveRound(fresh(), low, "strike", "grapple", ["finisher"]).damageToB).toBe(18);
    const ok: FighterState = { hp: 31, maxHp: 100, stamina: 100 };
    expect(resolveRound(fresh(), ok, "strike", "grapple", ["finisher"]).damageToB).toBe(12);
  });
  it("ring general doubles counters", () => {
    const carry = { counterA: true, counterB: false };
    const t = resolveTurn(fresh(), fresh(), ["strike", "block", "block"], ["grapple", "block", "block"], ["ring_general"], [], carry);
    expect(t.beats[0].damageToB).toBe(12 + 12);
    const plain = resolveTurn(fresh(), fresh(), ["strike", "block", "block"], ["grapple", "block", "block"], [], [], carry);
    expect(plain.beats[0].damageToB).toBe(12 + 6);
  });
  it("thick skin ignores the first bruise and never lifts you above 100", () => {
    expect(freshFighter(0, ["thick_skin"]).maxHp).toBe(100);
    expect(freshFighter(1, ["thick_skin"]).maxHp).toBe(100);
    expect(freshFighter(5, ["thick_skin"]).maxHp).toBe(84);
    expect(freshFighter(5).maxHp).toBe(80);
  });
  it("loadout keeps known skills, no repeats, at most two", () => {
    expect(loadout(["iron_guard", "iron_guard", "nonsense", "slippery", "finisher"])).toEqual(["iron_guard", "slippery"]);
  });
});

describe("turns and combos", () => {
  const fresh = (): FighterState => freshFighter(0);

  it("plays three beats and builds flow on consecutive hits", () => {
    // A strikes three times into three grapples: three wins in a row.
    const t = resolveTurn(fresh(), fresh(), ["strike", "strike", "strike"], ["grapple", "grapple", "grapple"]);
    expect(t.beats.map((x) => x.damageToB)).toEqual([12, 12 + 3, 12 + 6]);
    expect(t.beats[2].tags).toContainEqual({ kind: "flow", side: "a", streak: 3 });
  });

  it("a broken streak resets the flow", () => {
    const t = resolveTurn(fresh(), fresh(), ["strike", "block", "strike"], ["grapple", "grapple", "grapple"]);
    // win, lose (grapple beats block), win again: no flow on the third
    expect(t.beats[2].damageToB).toBe(12);
  });

  it("landing all three beats of a named combo adds its bonus", () => {
    const t = resolveTurn(fresh(), fresh(), ["strike", "strike", "heavy"], ["grapple", "heavy", "block"]);
    expect(t.landed.a).toBe("one_two_bomb");
    expect(t.beats[2].damageToB).toBe(24 + 6 + NAMED_COMBO_BONUS);
    expect(t.beats[2].tags).toContainEqual({ kind: "combo", side: "a", combo: "one_two_bomb" });
  });

  it("a named combo that doesn't fully land gives nothing extra", () => {
    const t = resolveTurn(fresh(), fresh(), ["strike", "strike", "heavy"], ["block", "heavy", "block"]);
    expect(t.landed.a).toBeNull();
  });

  it("winning with block or feint earns a counter on the next beat", () => {
    // Beat 1: B's block beats A's strike (counter ready). Beat 2: B's grapple beats A's block: 14 + 7.
    const t = resolveTurn(fresh(), fresh(), ["strike", "block", "feint"], ["block", "grapple", "feint"]);
    expect(t.beats[0].tags).toContainEqual({ kind: "counter_ready", side: "b" });
    expect(t.beats[1].tags).toContainEqual({ kind: "counter", side: "b" });
    expect(t.beats[1].damageToA).toBe(14 + 7 + 3); // counter plus flow for a second hit in a row
  });

  it("a counter earned on the last beat carries into the next turn", () => {
    const t1 = resolveTurn(fresh(), fresh(), ["feint", "feint", "strike"], ["feint", "feint", "block"]);
    expect(t1.carry.counterB).toBe(true);
    const t2 = resolveTurn(t1.after.a, t1.after.b, ["grapple", "block", "block"], ["strike", "block", "block"], [], [], t1.carry, 3);
    expect(t2.beats[0].tags).toContainEqual({ kind: "counter", side: "b" });
    expect(t2.beats[0].damageToA).toBe(12 + 6);
  });

  it("stops mid-turn on a knockout", () => {
    const low: FighterState = { hp: 10, maxHp: 100, stamina: 100 };
    const t = resolveTurn(fresh(), low, ["heavy", "heavy", "heavy"], ["block", "block", "block"]);
    expect(t.beats).toHaveLength(1);
    expect(t.outcome).toMatchObject({ over: true, winner: "a", reason: "knockout" });
  });

  it("a stamina-hungry combo stumbles on the beat it can't afford", () => {
    const tired: FighterState = { hp: 100, maxHp: 100, stamina: 30 };
    const t = resolveTurn(tired, fresh(), ["heavy", "heavy", "strike"], ["block", "block", "block"]);
    expect(t.beats[0].moveA).toBe("heavy"); // 30 - 25 + 10 = 15 left
    expect(t.beats[1].moveA).toBe("stumble"); // 15 < 25
    expect(t.beats[2].moveA).toBe("strike"); // 15 + 10 = 25
  });

  it("the whole fight is five turns", () => {
    expect(RULES.maxTurns * RULES.beatsPerTurn).toBe(RULES.maxRounds);
  });

  it("recognises named combos and costs combos", () => {
    expect(namedComboFor(["feint", "block", "heavy"])).toBe("bait_and_break");
    expect(namedComboFor(["feint", "block", "strike"])).toBeNull();
    expect(comboCost(["heavy", "heavy", "heavy"])).toBe(75);
  });
});
