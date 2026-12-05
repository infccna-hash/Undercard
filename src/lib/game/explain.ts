/**
 * Why a hit did what it did, and why a reply could hurt: read from the tags
 * the engine already records on every step. Pure: explain.test.ts.
 *
 * The bonuses with a fixed size are shown with their number; the rest of the
 * damage is the move itself (after skills and guards). A counter grows with
 * the hit it rides on, so it is named without a number and the move's share
 * isn't split out.
 */
import { RING, type Action, type Tag } from "./ring.ts";

export type HitPartKey = "base" | "guarded" | "ropes" | "open" | "flow" | "combo" | "finisher" | "counter";
export interface HitPart {
  key: HitPartKey;
  n?: number;
}

export interface ExplainStep {
  action: Action;
  damage: number;
  tags: readonly Tag[];
}

const FINISHER_BONUS = 3;

/** The parts that add up to one hit's damage, biggest reason last. Empty for a step that did no damage. */
export function hitParts(step: ExplainStep, ropesWeek = false): HitPart[] {
  if (step.damage <= 0) return [];
  const has = (k: Tag["kind"]) => step.tags.some((t) => t.kind === k);
  const extras: HitPart[] = [];
  if (has("ropes")) extras.push({ key: "ropes", n: RING.ropesBonus * (ropesWeek ? 2 : 1) });
  if (has("open")) extras.push({ key: "open", n: RING.openBonus });
  if (has("flow")) extras.push({ key: "flow", n: RING.flowBonus });
  if (has("combo")) extras.push({ key: "combo", n: RING.comboBonus });
  if (has("finisher")) extras.push({ key: "finisher", n: FINISHER_BONUS });
  const guarded = has("guarded") || has("parried");
  if (has("counter")) return [{ key: guarded ? "guarded" : "base" }, ...extras, { key: "counter" }];
  const base = step.damage - extras.reduce((s, p) => s + (p.n ?? 0), 0);
  return [{ key: guarded ? "guarded" : "base", n: base }, ...extras];
}

export type ThreatReason = "ropes" | "open" | "surge" | "flow" | "combo" | "counter";

/** Why their best reply hurts this much, in the order a player should fix it. */
export function threatReasons(steps: readonly ExplainStep[], plan: readonly Action[]): ThreatReason[] {
  const seen = new Set<ThreatReason>();
  for (const s of steps) {
    if (s.damage <= 0) continue;
    for (const t of s.tags) {
      if (t.kind === "ropes" || t.kind === "open" || t.kind === "flow" || t.kind === "combo" || t.kind === "counter") seen.add(t.kind);
    }
  }
  if (plan.includes("surge")) seen.add("surge");
  const order: ThreatReason[] = ["open", "ropes", "surge", "counter", "combo", "flow"];
  return order.filter((r) => seen.has(r));
}
