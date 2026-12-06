import { describe, expect, it } from "vitest";
import { campaignProgress, tierProblem } from "./campaign";
import { CHAMPION_BRAIN, houseBrain } from "./bots";

const house = ["wall", "hay", "liar"].map((h) => ({ id: h, handle: h }));

describe("the Basement campaign", () => {
  it("starts with every stage open on one star", () => {
    const c = campaignProgress(house, []);
    expect(c.stages.map((s) => s.tiers)).toEqual([[1], [1], [1]]);
    expect(c.stars).toBe(0);
    expect(c.title).toBeNull();
    expect(c.nextTitle).toEqual({ title: "regular", stars: 3 });
  });

  it("a win opens the next difficulty; stars are your best win", () => {
    const c = campaignProgress(house, [{ opponent_id: "wall", tier: 1 }, { opponent_id: "wall", tier: 2 }, { opponent_id: "wall", tier: 1 }]);
    expect(c.stages[0]).toMatchObject({ stars: 2, tiers: [1, 2, 3] });
    expect(c.stages[1]).toMatchObject({ stars: 0, tiers: [1] });
    expect(tierProblem(c, "liar", 1)).toBeNull();
    expect(tierProblem(c, "hay", 2)).toMatch(/1 star first/);
    expect(tierProblem(c, "wall", 3)).toBeNull();
  });

  it("titles come with stars, and two stars everywhere opens the championship", () => {
    const wins = house.map((h) => ({ opponent_id: h.id, tier: 2 }));
    const c = campaignProgress(house, wins);
    expect(c.stars).toBe(6);
    expect(c.title).toBe("veteran");
    expect(c.championOpen).toBe(true);
    expect(tierProblem(c, "the_keeper", 4)).toBeNull();
    expect(tierProblem(campaignProgress(house, []), "wall", 4)).toMatch(/championship/);
    const champ = campaignProgress(house, [...wins, { opponent_id: "liar", tier: 4 }]);
    expect(champ.champion).toBe(true);
    expect(champ.title).toBe("champion");
  });

  it("harder tiers think further and wobble less", () => {
    expect(houseBrain("haymaker", 1).depth).toBe(1);
    expect(houseBrain("haymaker", 2).depth).toBe(3);
    expect(houseBrain("haymaker", 3).noise).toBeLessThan(houseBrain("haymaker", 2).noise);
    expect(houseBrain("haymaker", 4)).toEqual(CHAMPION_BRAIN);
  });
});
