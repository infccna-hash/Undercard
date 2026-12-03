import { describe, expect, it } from "vitest";
import { legalPlans, newBoard, outcomeOf, playTurn, type Action, type Board, type Side } from "./ring";
import { choosePlan, randomPlan } from "./ring-ai";
import {
  GHOST_MIN_SAMPLES,
  HOUSE_BRAINS,
  HOUSE_STYLES,
  buildGhostModel,
  ghostPlan,
  ghostStyle,
  ghostTells,
  housePlan,
  seededRng,
  type GhostSample,
  type HouseStyle,
} from "./bots";

const noEdges = { a: [], b: [] } as Record<Side, never[]>;

/** A whole fight: `pa` in the challenger's corner against `pb`. */
function playOut(pa: (b: Board) => Action[], pb: (b: Board) => Action[]) {
  let b = newBoard(100, 100);
  let o = outcomeOf(b);
  const used: Action[] = [];
  while (!o.over) {
    const plan = (b.toMove === "a" ? pa : pb)(b);
    if (b.toMove === "a") used.push(...plan);
    const t = playTurn(b, plan);
    b = t.after;
    o = t.outcome;
  }
  return { winner: o.over ? o.winner : null, used };
}

describe("house fighters", () => {
  it("every style only ever plays legal plans", () => {
    for (const style of HOUSE_STYLES) {
      const rng = seededRng(style);
      let b = newBoard(100, 100);
      for (let i = 0; i < 12 && !outcomeOf(b).over; i++) {
        const plan = housePlan(style, b, noEdges, rng);
        expect(legalPlans(b).map((p) => p.join())).toContain(plan.join());
        b = playTurn(b, plan).after;
      }
    }
  });

  it("each style shows its habit", () => {
    const share = (style: HouseStyle, action: Action) => {
      let hits = 0, total = 0;
      for (let i = 0; i < 6; i++) {
        const rng = seededRng(`${style}${i}`);
        const r = playOut((b) => housePlan(style, b, noEdges, rng), (b) => choosePlan(b, { depth: 1, noise: 3 }, noEdges, rng));
        hits += r.used.filter((x) => x === action).length;
        total += r.used.length;
      }
      return hits / total;
    };
    expect(share("wall", "block")).toBeGreaterThan(0.3);
    expect(share("haymaker", "heavy")).toBeGreaterThan(0.12);
    expect(share("liar", "feint") + share("liar", "retreat")).toBeGreaterThan(0.15);
    expect(share("clinch", "grapple") + share("clinch", "shove")).toBeGreaterThan(0.12);
  });

  it("the ladder gets harder: the Old Timer beats Coin Flip nearly every time", () => {
    let oldTimer = 0;
    for (let i = 0; i < 10; i++) {
      const rng = seededRng(`ladder${i}`);
      const first = i % 2 === 0;
      const ot = (b: Board) => housePlan("adaptive", b, noEdges, rng);
      const cf = (b: Board) => housePlan("random", b, noEdges, rng);
      const r = first ? playOut(ot, cf) : playOut(cf, ot);
      if (r.winner === (first ? "a" : "b")) oldTimer++;
    }
    expect(oldTimer).toBeGreaterThanOrEqual(9);
  });

  it("is beatable: thinking further than a one-turn fighter wins more often than not", () => {
    let wins = 0;
    for (let i = 0; i < 16; i++) {
      const rng = seededRng(`beat${i}`);
      const first = i % 2 === 0;
      const me = (b: Board) => choosePlan(b, { depth: 3, noise: 2 }, noEdges, rng);
      const mirror = (b: Board) => housePlan("mirror", b, noEdges, rng);
      const r = first ? playOut(me, mirror) : playOut(mirror, me);
      if (r.winner === (first ? "a" : "b")) wins++;
    }
    expect(wins).toBeGreaterThan(8);
  });

  it("random play loses to even the gentlest thinker", () => {
    let wins = 0;
    for (let i = 0; i < 10; i++) {
      const rng = seededRng(`rand${i}`);
      const r = playOut((b) => housePlan("mirror", b, noEdges, rng), (b) => randomPlan(b, noEdges, rng));
      if (r.winner === "a") wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(9);
  });

  it("the Keeper thinks deepest and wobbles least", () => {
    expect(HOUSE_BRAINS.keeper.depth).toBe(3);
    expect(HOUSE_BRAINS.keeper.noise).toBeLessThan(HOUSE_BRAINS.adaptive.noise);
  });
});

describe("ghosts", () => {
  /** A player who opens with a step in, and always answers a heavy by covering up. */
  function habitSamples(n: number): GhostSample[] {
    const out: GhostSample[] = [];
    const cycle: Action[] = ["strike", "grapple", "strike", "advance"];
    for (let i = 0; i < n; i++) {
      const round = (i % 6) + 1;
      const prevOpp: Action | undefined = round === 1 ? undefined : i % 3 === 0 ? "heavy" : "strike";
      const move: Action = round === 1 ? "advance" : prevOpp === "heavy" ? "block" : cycle[i % cycle.length];
      out.push({ move, round, prevOpp });
    }
    return out;
  }

  it("leans towards the player's habits", () => {
    const model = buildGhostModel(habitSamples(120));
    const afterHeavy = ghostStyle(model, "heavy", false);
    expect(afterHeavy.block!).toBeGreaterThan(afterHeavy.heavy!);
    expect(ghostStyle(model, undefined, true).advance!).toBeGreaterThan(0);
  });

  it("still only plays legal plans", () => {
    const model = buildGhostModel(habitSamples(60));
    const rng = seededRng("legal");
    let b = newBoard(100, 100);
    for (let i = 0; i < 10 && !outcomeOf(b).over; i++) {
      const plan = ghostPlan(model, b, noEdges, "heavy", rng);
      expect(legalPlans(b).map((p) => p.join())).toContain(plan.join());
      b = playTurn(b, plan).after;
    }
  });

  it("describes its tells in plain words", () => {
    const tells = ghostTells(buildGhostModel(habitSamples(120)));
    expect(tells.length).toBeGreaterThan(0);
    expect(tells.join(" ")).toMatch(/After your heavy, answers with guard|Opens with step in/);
  });

  it("needs a minimum of evidence, and ignores junk", () => {
    expect(GHOST_MIN_SAMPLES).toBeGreaterThanOrEqual(5);
    expect(buildGhostModel([{ move: "stumble" as Action, round: 1 }]).samples).toBe(0);
  });
});
