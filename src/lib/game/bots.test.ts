import { describe, expect, it } from "vitest";
import { legalPlans, newBoard, outcomeOf, playTurn, type Action, type Board, type Side } from "./ring";
import { choosePlan, randomPlan } from "./ring-ai";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CHAMPION_BRAIN,
  CHAMPION_TIER,
  GHOST_MIN_SAMPLES,
  HOUSE_LADDER,
  HOUSE_SKILLS,
  MAX_HABIT,
  MAX_TIER,
  MIN_NOISE,
  houseBandOf,
  houseBrain,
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

  it("the ladder gets harder: the Old Timer beats Coin Flip most of the time (scripts/basement-gate.mts measures by how much)", () => {
    let oldTimer = 0;
    for (let i = 0; i < 10; i++) {
      const rng = seededRng(`ladder${i}`);
      const first = i % 2 === 0;
      const ot = (b: Board) => housePlan("adaptive", b, noEdges, rng);
      const cf = (b: Board) => housePlan("random", b, noEdges, rng);
      const r = first ? playOut(ot, cf) : playOut(cf, ot);
      if (r.winner === (first ? "a" : "b")) oldTimer++;
    }
    // One-star Old Timer wobbles 25 three turns deep so a newcomer can beat him about half the time;
    // Coin Flip still loses to him most of the time.
    expect(oldTimer).toBeGreaterThanOrEqual(7);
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

describe("the Basement ladder", () => {
  it("no star is easier than the one below it by construction: same habit, depth never drops, wobble always drops", () => {
    for (const style of HOUSE_STYLES) {
      const [one, two, three] = HOUSE_LADDER[style];
      expect(two.depth).toBe(3);
      expect(three.depth).toBe(3);
      expect(two.depth).toBeGreaterThanOrEqual(one.depth);
      expect(three.noise).toBeLessThan(two.noise);
      if (one.depth === two.depth) expect(two.noise).toBeLessThan(one.noise);
      expect(two.style).toEqual(one.style);
      expect(three.style).toEqual(one.style);
    }
    expect(CHAMPION_BRAIN.depth).toBe(3);
    expect(CHAMPION_BRAIN.noise).toBeLessThan(HOUSE_LADDER.keeper[2].noise);
  });

  it("every rung wobbles at least MIN_NOISE and no habit passes MAX_HABIT", () => {
    for (const brain of [...HOUSE_STYLES.flatMap((s) => HOUSE_LADDER[s]), CHAMPION_BRAIN]) {
      expect(brain.noise).toBeGreaterThanOrEqual(MIN_NOISE);
      for (const w of Object.values(brain.style ?? {})) expect(Math.abs(w ?? 0)).toBeLessThanOrEqual(MAX_HABIT);
    }
  });

  it("houseBrain reads the ladder, and anything past three stars is the championship", () => {
    expect(houseBrain("wall", 1)).toBe(HOUSE_LADDER.wall[0]);
    expect(houseBrain("wall", 3)).toBe(HOUSE_LADDER.wall[2]);
    expect(houseBrain("wall", 0)).toBe(HOUSE_LADDER.wall[0]);
    expect(houseBrain("keeper", CHAMPION_TIER)).toBe(CHAMPION_BRAIN);
  });

  it("bands climb: stage by stage within a star, star by star for each fighter, the Keeper on top", () => {
    const stages = HOUSE_STYLES.filter((s) => s !== "keeper");
    for (let t = 1; t <= MAX_TIER; t++) {
      for (let i = 1; i < stages.length; i++) expect(houseBandOf(stages[i], t)[0]).toBeGreaterThan(houseBandOf(stages[i - 1], t)[0]);
    }
    for (const s of HOUSE_STYLES) {
      for (let t = 2; t <= (s === "keeper" ? CHAMPION_TIER : MAX_TIER); t++) expect(houseBandOf(s, t)[0]).toBeGreaterThan(houseBandOf(s, t - 1)[0]);
      for (let t = 1; t <= MAX_TIER; t++) {
        const [lo, hi] = houseBandOf(s, t);
        expect(lo).toBeGreaterThanOrEqual(0);
        expect(hi).toBeLessThanOrEqual(1);
        expect(hi).toBeGreaterThan(lo);
      }
    }
    expect(houseBandOf("keeper", 1)[0]).toBeGreaterThan(houseBandOf("adaptive", 1)[0]);
  });

  it("the gate measures house fighters with the skills the database gives them", () => {
    const dir = join(__dirname, "../../../supabase/migrations");
    const sql = readFileSync(join(dir, "20261202020000_intel_skills.sql"), "utf8") + readFileSync(join(dir, "20261202040000_cult.sql"), "utf8");
    const handles: Record<HouseStyle, string> = {
      random: "coin_flip", wall: "the_wall", haymaker: "haymaker", liar: "the_liar", clinch: "clinch_king",
      mirror: "mirror_man", counter: "counterpunch", adaptive: "old_timer", keeper: "the_keeper",
    };
    for (const s of HOUSE_STYLES.filter((x) => x !== "keeper")) {
      const m = sql.match(new RegExp(`equipped_skills = array\\[([^\\]]*)\\]\\s+where handle = '${handles[s]}'`));
      expect(m, handles[s]).not.toBeNull();
      expect(m![1].split(",").map((x) => x.trim().replace(/'/g, ""))).toEqual([...HOUSE_SKILLS[s]]);
    }
    expect(sql).toContain(`array[${HOUSE_SKILLS.keeper.map((x) => `'${x}'`).join(", ")}]`);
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
