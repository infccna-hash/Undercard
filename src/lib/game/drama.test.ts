import { describe, expect, it } from "vitest";
import { dramaFor } from "./drama";
import { newBoard, type Board } from "./ring";

const at = (a: Partial<Board["a"]>, b: Partial<Board["b"]>): Board => {
  const x = newBoard(100, 100);
  return { ...x, a: { ...x.a, pos: 2, ...a }, b: { ...x.b, pos: 3, ...b } };
};

describe("drama callouts", () => {
  it("dropping into the last fifth of health is desperate", () => {
    expect(dramaFor([{ actor: "a", board: at({}, { hp: 18 }) }], 0, at({}, { hp: 30 }))).toEqual({ kind: "desperate", side: "b" });
  });
  it("taking the lead after being well behind is a comeback; a small swing just takes the lead", () => {
    const start = at({ hp: 40 }, { hp: 80 });
    const steps = [{ actor: "a" as const, board: at({ hp: 40 }, { hp: 60 }) }, { actor: "a" as const, board: at({ hp: 40 }, { hp: 38 }) }];
    expect(dramaFor(steps, 1, start)).toEqual({ kind: "comeback", side: "a" });
    expect(dramaFor([{ actor: "a", board: at({ hp: 70 }, { hp: 68 }) }], 0, at({ hp: 70 }, { hp: 75 }))).toEqual({ kind: "lead", side: "a" });
  });
  it("pinned on the ropes, or out of stamina", () => {
    expect(dramaFor([{ actor: "a", board: at({ pos: 5 }, { pos: 6 }) }], 0, at({ pos: 4 }, { pos: 5 }))).toEqual({ kind: "cornered", side: "b" });
    expect(dramaFor([{ actor: "a", board: at({ stamina: 0 }, {}) }], 0, at({ stamina: 2 }, {}))).toEqual({ kind: "exhausted", side: "a" });
    expect(dramaFor([{ actor: "a", board: at({}, {}) }], 0, at({}, {}))).toBeNull();
  });
});
