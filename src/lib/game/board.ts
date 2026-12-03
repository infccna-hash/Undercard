import { RULES, newBoard, type Board } from "./engine";
import type { Fight } from "@/lib/types";

/** A fight's board: what's stored, or the opening position for a fight that hasn't got one yet. */
export function boardOf(f: Fight): Board & { steps: number } {
  const stored = f.board as (Board & { steps?: number }) | null;
  if (stored && stored.a && stored.b) return { ...stored, steps: stored.steps ?? 0 };
  const b = newBoard(f.a_max_hp ?? RULES.baseHp, f.b_max_hp ?? RULES.baseHp);
  b.a.hp = f.a_hp ?? b.a.hp;
  b.b.hp = f.b_hp ?? b.b.hp;
  return { ...b, steps: 0 };
}

