import { NAMED_COMBOS, type Action, type Tag } from "@/lib/game/ring";
import type { Key } from "./dict";

type T = (key: Key, vars?: Record<string, string | number>) => string;

/** One action, told in the viewer's language. `me` did it to `them`. */
export function narrateIn(t: T, s: { action: Action; damage: number; tags: readonly Tag[] }, me: string, them: string): string {
  const has = (k: Tag["kind"]) => s.tags.some((x) => x.kind === k);
  const combo = s.tags.find((x) => x.kind === "combo");
  const v = { me, them, dmg: s.damage };
  const comboLine = combo && combo.kind === "combo" ? ` ${t("nar.combo", { combo: NAMED_COMBOS[combo.combo].label })}` : "";
  switch (s.action) {
    case "advance": return t("nar.advance", v);
    case "retreat": return t("nar.retreat", v);
    case "shove": return t("nar.shove", v);
    case "block": return t("nar.block", v);
    case "rest": return t("nar.rest", v);
    case "feint": return t(has("guard_broken") ? "nar.feint.hit" : "nar.feint.miss", v);
    case "strike": return has("guarded") ? t("nar.strike.guard", v) : t("nar.strike", v) + comboLine;
    case "heavy": return has("guarded") ? t("nar.heavy.guard", v) : t("nar.heavy", v) + comboLine;
    case "grapple": return t(has("guard_broken") ? "nar.grapple.break" : "nar.grapple", v) + comboLine;
    case "long_jab": return t(has("guarded") || has("parried") ? "nar.long_jab.guard" : "nar.long_jab", v);
    case "throw": return t("nar.throw", v);
    case "parry": return t("nar.parry", v);
    case "charge": return t(has("guarded") || has("parried") ? "nar.charge.guard" : "nar.charge", v);
    case "surge": return t("nar.surge", v);
    case "stab": return t(has("guarded") ? "nar.stab.guard" : "nar.stab", v);
    case "swing": return t(has("guarded") ? "nar.swing.guard" : "nar.swing", v);
    case "sand": return t("nar.sand", v);
  }
}
