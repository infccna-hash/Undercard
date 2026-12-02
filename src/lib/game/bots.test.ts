import { describe, expect, it } from "vitest";
import { BEATS, MOVES, MOVE_INFO, checkOutcome, freshFighter, resolveRound, type FighterState, type Move } from "./engine";
import {
  GHOST_MIN_SAMPLES,
  HOUSE_STYLES,
  buildGhostModel,
  ghostMove,
  ghostTells,
  houseMove,
  seededRng,
  type BotView,
  type GhostSample,
  type HouseStyle,
} from "./bots";

const view = (over: Partial<BotView> = {}): BotView => ({
  me: freshFighter(0),
  opp: freshFighter(0),
  myMoves: [],
  oppMoves: [],
  ...over,
});

/** Plays a whole fight: style A (a house style) against a fixed move function. */
function playOut(style: HouseStyle, other: (v: BotView, r: () => number) => Move, seed: string) {
  const rng = seededRng(seed);
  let a: FighterState = freshFighter(0), b: FighterState = freshFighter(0);
  const ma: (Move | "stumble")[] = [], mb: (Move | "stumble")[] = [];
  for (let round = 1; ; round++) {
    const pa = houseMove(style, { me: a, opp: b, myMoves: ma, oppMoves: mb }, rng);
    const pb = other({ me: b, opp: a, myMoves: mb, oppMoves: ma }, rng);
    const r = resolveRound(a, b, pa, pb);
    ma.push(r.moveA); mb.push(r.moveB);
    a = r.after.a; b = r.after.b;
    const o = checkOutcome(a, b, round);
    if (o.over) return { winner: o.winner, stumblesA: ma.filter((m) => m === "stumble").length };
  }
}

describe("house fighters", () => {
  it("every style only throws affordable moves", () => {
    const rng = seededRng("afford");
    for (const style of HOUSE_STYLES) {
      for (let stamina = 0; stamina <= 100; stamina += 5) {
        for (let i = 0; i < 40; i++) {
          const m = houseMove(style, view({ me: { hp: 50, maxHp: 100, stamina: Math.max(stamina, 5) }, oppMoves: ["strike", "heavy"] }), rng);
          expect(MOVE_INFO[m].cost).toBeLessThanOrEqual(Math.max(stamina, 5));
        }
      }
    }
  });

  it("no style ever stumbles over a whole fight", () => {
    for (const style of HOUSE_STYLES) {
      const res = playOut(style, () => "strike", `stumble-${style}`);
      expect(res.stumblesA).toBe(0);
    }
  });

  it("each style shows its tell", () => {
    const rng = seededRng("tells");
    const share = (style: HouseStyle, m: Move, v = view()) => {
      let n = 0;
      for (let i = 0; i < 2000; i++) if (houseMove(style, v, rng) === m) n++;
      return n / 2000;
    };
    expect(share("wall", "block")).toBeGreaterThan(0.45);
    expect(share("haymaker", "heavy")).toBeGreaterThan(0.75);
    expect(share("liar", "feint")).toBeGreaterThan(0.45);
    expect(share("clinch", "grapple")).toBeGreaterThan(0.45);
    expect(share("mirror", "grapple", view({ oppMoves: ["grapple"] }))).toBeGreaterThan(0.85);
    const counterVsHeavy = (() => {
      let n = 0;
      for (let i = 0; i < 2000; i++) {
        const m = houseMove("counter", view({ oppMoves: ["heavy"] }), rng);
        if (BEATS[m].includes("heavy")) n++;
      }
      return n / 2000;
    })();
    expect(counterVsHeavy).toBeGreaterThan(0.8);
  });

  it("the tell is exploitable: playing the counter beats the predictable styles most of the time", () => {
    const exploit: Partial<Record<HouseStyle, Move>> = { wall: "grapple", haymaker: "feint", liar: "block", clinch: "strike" };
    for (const [style, counter] of Object.entries(exploit) as [HouseStyle, Move][]) {
      let wins = 0;
      for (let i = 0; i < 200; i++) {
        const res = playOut(style, (v) => (v.me.stamina >= MOVE_INFO[counter].cost ? counter : "block"), `${style}-${i}`);
        if (res.winner === "b") wins++;
      }
      expect(wins / 200, `${style} should lose to ${counter}`).toBeGreaterThan(0.6);
    }
  });

  it("Old Timer punishes a one-move player", () => {
    let wins = 0;
    for (let i = 0; i < 200; i++) if (playOut("adaptive", () => "block", `ot-${i}`).winner === "a") wins++;
    expect(wins / 200).toBeGreaterThan(0.8);
  });
});

describe("ghosts", () => {
  /** A player who opens with strike, and always answers a heavy with feint. */
  function habitSamples(n: number): GhostSample[] {
    const out: GhostSample[] = [];
    const cycle: Move[] = ["strike", "grapple", "block", "strike"];
    for (let i = 0; i < n; i++) {
      const round = (i % 6) + 1;
      const prevOpp: Move | undefined = round === 1 ? undefined : i % 3 === 0 ? "heavy" : "strike";
      const move: Move = round === 1 ? "strike" : prevOpp === "heavy" ? "feint" : cycle[i % cycle.length];
      out.push({ move, round, prevOpp, prevOwn: round === 1 ? undefined : "strike" });
    }
    return out;
  }

  it("reproduces a player's strong habit", () => {
    const model = buildGhostModel(habitSamples(120));
    const rng = seededRng("habit");
    let feints = 0;
    for (let i = 0; i < 1000; i++) {
      if (ghostMove(model, view({ myMoves: ["strike"], oppMoves: ["heavy"] }), rng) === "feint") feints++;
    }
    expect(feints / 1000).toBeGreaterThan(0.6);
  });

  it("opens the way the player opens", () => {
    const model = buildGhostModel(habitSamples(120));
    const rng = seededRng("opener");
    let strikes = 0;
    for (let i = 0; i < 1000; i++) if (ghostMove(model, view(), rng) === "strike") strikes++;
    expect(strikes / 1000).toBeGreaterThan(0.6);
  });

  it("respects stamina even when the habit is heavy", () => {
    const model = buildGhostModel(Array.from({ length: 30 }, (_, i) => ({ move: "heavy" as Move, round: (i % 5) + 1 })));
    const rng = seededRng("tired");
    for (let i = 0; i < 300; i++) {
      const m = ghostMove(model, view({ me: { hp: 50, maxHp: 100, stamina: 20 }, myMoves: ["heavy"], oppMoves: ["block"] }), rng);
      expect(m).not.toBe("heavy");
    }
  });

  it("describes its tells in plain words", () => {
    const tells = ghostTells(buildGhostModel(habitSamples(120)));
    expect(tells.length).toBeGreaterThan(0);
    expect(tells.join(" ")).toMatch(/heavy, answers with feint|Opens with strike/);
  });

  it("needs a minimum of evidence", () => {
    expect(GHOST_MIN_SAMPLES).toBeGreaterThanOrEqual(5);
    expect(MOVES.length).toBe(5);
  });
});
