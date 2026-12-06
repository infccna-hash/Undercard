/** Explaining hits from the engine's own tags: the parts must add up to the damage the engine dealt. */
import { describe, expect, it } from "vitest";
import { newBoard, playTurn, legalPlans, type Board, type Edge } from "./ring";
import { RING, ropesBonusOf, WEEKLY_RULES } from "./ring";
import { hitParts, threatBonus, threatReasons } from "./explain";
import { threatText } from "./explain-text";
import { translate, type Key } from "@/lib/i18n/dict";

/** The fight Yassine showed: Coin Flip (quick_jab) on a full meter, you on the ropes and open. */
function ropesAndOpen(): Board {
  const b = newBoard(140, 140);
  b.turn = 16;
  b.toMove = "b";
  b.a.pos = 0;
  b.b.pos = 1;
  b.a.open = true;
  b.b.momentum = 3;
  return b;
}
const coin: Edge[] = ["quick_jab"];

describe("hitParts", () => {
  it("reads Coin Flip's turn exactly: 6 + ropes 4 + open 6, then 6 + ropes 4 + second hit 3", () => {
    const t = playTurn(ropesAndOpen(), ["strike", "surge", "strike", "strike"], coin, []);
    const hits = t.steps.filter((s) => s.damage > 0);
    expect(hits.map((s) => s.damage)).toEqual([16, 13, 13]);
    expect(hitParts(hits[0])).toEqual([{ key: "base", n: 6 }, { key: "ropes", n: 4 }, { key: "open", n: 6 }]);
    expect(hitParts(hits[1])).toEqual([{ key: "base", n: 6 }, { key: "ropes", n: 4 }, { key: "flow", n: 3 }]);
  });

  it("always adds up to the damage dealt, over many real turns", () => {
    let checked = 0;
    for (let pos = 0; pos <= 4; pos++) {
      const b = ropesAndOpen();
      b.a.pos = pos;
      b.b.pos = pos + 1;
      for (const plan of legalPlans(b, coin, [])) {
        for (const s of playTurn(b, plan, coin, []).steps) {
          const parts = hitParts(s);
          if (!s.damage) { expect(parts).toEqual([]); continue; }
          if (parts.some((p) => p.key === "counter")) continue;
          expect(parts.reduce((x, p) => x + (p.n ?? 0), 0)).toBe(s.damage);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it("doubles the ropes in ropes week", () => {
    const hit = { action: "strike" as const, damage: 16, tags: [{ kind: "ropes" as const }] };
    expect(hitParts(hit, true)).toEqual([{ key: "base", n: 8 }, { key: "ropes", n: 8 }]);
  });
});

describe("threatReasons", () => {
  it("names why their best reply hurts, worst habit first", () => {
    const plan = ["strike", "surge", "strike", "strike"] as const;
    const t = playTurn(ropesAndOpen(), [...plan], coin, []);
    expect(threatReasons(t.steps, plan)).toEqual(["open", "ropes", "surge", "flow"]);
  });
  it("says nothing when nothing helped them", () => {
    expect(threatReasons([{ action: "strike", damage: 8, tags: [] }], ["strike"])).toEqual([]);
  });
});

describe("the numbers come from the engine", () => {
  const en = (k: Key, v?: Record<string, string | number>) => translate("en", k, v);
  const fr = (k: Key, v?: Record<string, string | number>) => translate("fr", k, v);
  const ar = (k: Key, v?: Record<string, string | number>) => translate("ar", k, v);
  const plan = ["strike", "surge", "strike", "strike"] as const;
  const steps = () => playTurn(ropesAndOpen(), [...plan], coin, []).steps;

  it("says the ropes are worth double in ropes week, in the planner too", () => {
    expect(threatBonus("ropes")).toBe(RING.ropesBonus);
    expect(threatBonus("ropes", ["ropes_week"])).toBe(RING.ropesBonus * RING.ropesWeekFactor);
    expect(threatText(en, steps(), plan, ["ropes_week"])).toContain(`on the ropes (+${RING.ropesBonus * RING.ropesWeekFactor} a hit)`);
    expect(threatText(en, steps(), plan)).toContain(`on the ropes (+${RING.ropesBonus} a hit)`);
    expect(WEEKLY_RULES.ropes_week.blurb).toContain(`+${ropesBonusOf(["ropes_week"])} instead of +${RING.ropesBonus}`);
  });

  it("fills every number in every language", () => {
    for (const t of [en, fr, ar]) {
      const s = threatText(t, steps(), plan, ["ropes_week"]);
      expect(s).not.toMatch(/\{n\}/);
      expect(s).toContain(`+${RING.openBonus}`);
      expect(s).toContain(`+${RING.ropesBonus * RING.ropesWeekFactor}`);
      expect(s).toContain(`+${RING.flowBonus}`);
    }
  });

  it("reads the finisher bonus from the engine", () => {
    const hit = { action: "strike" as const, damage: 6 + RING.finisherBonus, tags: [{ kind: "finisher" as const }] };
    expect(hitParts(hit)).toEqual([{ key: "base", n: 6 }, { key: "finisher", n: RING.finisherBonus }]);
  });
});
