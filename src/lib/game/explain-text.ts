/** Words for explain.ts, through whichever translator the caller has (server getT or client useT). */
import type { Key } from "@/lib/i18n/dict";
import { hitParts, threatBonus, threatReasons, type ExplainStep } from "./explain.ts";
import type { Action, Edge } from "./ring.ts";

type T = (k: Key, v?: Record<string, string | number>) => string;

/** "strike 6 · ropes +4 · open +6", or "" for a step that did no damage. */
export function hitPartsText(t: T, step: ExplainStep, ropesWeek = false): string {
  const action = t(`act.${step.action}` as Key).toLowerCase();
  return hitParts(step, ropesWeek)
    .map((p) => {
      if (p.key === "base") return p.n === undefined ? t("hit.baseOnly", { action }) : t("hit.base", { action, n: p.n });
      if (p.key === "guarded") return p.n === undefined ? t("hit.guardedOnly") : t("hit.guarded", { n: p.n });
      if (p.key === "counter") return t("hit.counter");
      return t(`hit.${p.key}` as Key, { n: p.n ?? 0 });
    })
    .join(" · ");
}

/**
 * "Because: you'd be open (+6), you'd be on the ropes (+4 a hit)." or "" when
 * nothing helped them. attackerEdges are the replying fighter's: in ropes
 * week the ropes say +8.
 */
export function threatText(t: T, steps: readonly ExplainStep[], plan: readonly Action[], attackerEdges: readonly Edge[] = []): string {
  const reasons = threatReasons(steps, plan);
  return reasons.length
    ? t("threat.because", { list: reasons.map((r) => t(`threat.${r}` as Key, { n: threatBonus(r, attackerEdges) ?? "" })).join(", ") })
    : "";
}
