import { describe, expect, it } from "vitest";
import { fightStory, storyPoints, type StoryBeat } from "./story";

const hit = (actor: "a" | "b", action: string, damage: number, turn: number, tags: string[] = []): StoryBeat => ({
  turn, actor, move_a: actor === "a" ? action : "wait", move_b: actor === "b" ? action : "wait",
  damage_to_a: actor === "b" ? damage : 0, damage_to_b: actor === "a" ? damage : 0, tags: tags.map((kind) => ({ kind })),
});

describe("why the fight went that way", () => {
  it("adds up damage by source and finds the finishing blow", () => {
    const st = fightStory([hit("a", "strike", 8, 1), hit("b", "heavy", 30, 2, ["counter"]), hit("b", "strike", 11, 2, ["flow"]), hit("a", "heavy", 20, 3), hit("b", "heavy", 26, 4, ["open"]), hit("b", "heavy", 20, 4)], { a: 84, b: 100 });
    expect(st.a.dealt).toBe(28);
    expect(st.b.dealt).toBe(87);
    expect(st.b.bySource.counter).toBe(30);
    expect(st.b.biggest).toEqual({ action: "heavy", damage: 30, turn: 2 });
    expect(st.finisher).toEqual({ side: "b", action: "heavy", damage: 20, turn: 4, trap: false });
    const pts = storyPoints(st, "a").map((p) => p.key);
    expect(pts).toContain("story.headStart");
    expect(pts).toContain("story.src.counter");
    expect(pts.length).toBeLessThanOrEqual(3);
  });

  it("a trap's damage counts for whoever set it, and can be the finisher", () => {
    const st = fightStory([{ turn: 5, actor: "a", move_a: "strike", move_b: "wait", damage_to_a: 8, damage_to_b: 0, tags: [{ kind: "trapped" }] }], { a: 8, b: 100 });
    expect(st.b.bySource.trap).toBe(8);
    expect(st.finisher).toMatchObject({ side: "b", trap: true });
  });
});

import { fightLabels } from "./story";
describe("fight labels", () => {
  it("names what actually happened", () => {
    const comeback = fightStory([hit("b", "heavy", 60, 1), hit("a", "heavy", 50, 2), hit("a", "heavy", 50, 3), hit("b", "strike", 70, 4), hit("a", "strike", 45, 5)], { a: 140, b: 140 });
    expect(fightLabels(comeback, "a")).toEqual(expect.arrayContaining(["comeback", "survivor"]));
    const stomp = fightStory([hit("a", "heavy", 70, 1), hit("b", "strike", 8, 2), hit("a", "heavy", 70, 3)], { a: 140, b: 140 });
    expect(fightLabels(stomp, "a")).toContain("untouched");
    expect(fightLabels(stomp, "a", { revenge: true })).toContain("revenge");
    expect(fightLabels(fightStory([], { a: 140, b: 140 }), null)).toEqual([]);
  });
});
