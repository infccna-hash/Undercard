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
  loadout,
  maxHpFor,
  resolveRound,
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
  it("deep lungs makes heavy cheaper", () => {
    const tired: FighterState = { hp: 100, maxHp: 100, stamina: 20 };
    expect(resolveRound(tired, fresh(), "heavy", "block", ["deep_lungs"]).moveA).toBe("heavy");
    expect(resolveRound(tired, fresh(), "heavy", "block").moveA).toBe("stumble");
  });
  it("thick skin softens bruises but never lifts you above 100", () => {
    expect(freshFighter(0, ["thick_skin"]).maxHp).toBe(100);
    expect(freshFighter(5, ["thick_skin"]).maxHp).toBe(85);
    expect(freshFighter(5).maxHp).toBe(80);
  });
  it("loadout keeps known skills, no repeats, at most two", () => {
    expect(loadout(["iron_guard", "iron_guard", "nonsense", "slippery", "finisher"])).toEqual(["iron_guard", "slippery"]);
  });
});
