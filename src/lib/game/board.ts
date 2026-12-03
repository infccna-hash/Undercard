import { RULES, edgesFor, newBoard, normalizeFighter, type Board, type Edge, type Side } from "./engine";
import type { Fight } from "@/lib/types";

/** A fight's board: what's stored, or the opening position for a fight that hasn't got one yet. */
export function boardOf(f: Fight): Board & { steps: number } {
  const stored = f.board as (Board & { steps?: number }) | null;
  if (stored && stored.a && stored.b) return { ...stored, a: normalizeFighter(stored.a), b: normalizeFighter(stored.b), steps: stored.steps ?? 0 };
  const b = newBoard(f.a_max_hp ?? RULES.baseHp, f.b_max_hp ?? RULES.baseHp);
  b.a.hp = f.a_hp ?? b.a.hp;
  b.b.hp = f.b_hp ?? b.b.hp;
  return { ...b, steps: 0 };
}


/** Both fighters' edges in a fight: skills, style and the week's rule. */
export function fightEdges(f: Pick<Fight, "a_skills" | "b_skills" | "rule_key"> & { a_style?: string | null; b_style?: string | null }): Record<Side, Edge[]> {
  return { a: edgesFor(f.a_skills, f.rule_key, f.a_style), b: edgesFor(f.b_skills, f.rule_key, f.b_style) };
}
