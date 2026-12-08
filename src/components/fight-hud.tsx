import Link from "next/link";
import { FighterAvatar, MoveToken, RankBadge } from "@/components/game-ui";
import { HealthBar, StaminaBar } from "@/components/health-bar";
import { SkillChip } from "@/components/street-ui";
import { loadout } from "@/lib/game/engine";
import { RULES, fillNarration } from "@/lib/game/engine";
import { ago, name, signed } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";
import type { Fight, FightRound, Profile } from "@/lib/types";

/* Fight screen pieces: the HUD, the last exchange, and the result banner. */

/** Why a fight that went the distance ended the way it did, or null. */
export function decisionWhy(fight: Fight, a: Profile, b: Profile, t: (k: "result.decisionWhy" | "result.drawWhy", v: Record<string, string | number>) => string): string | null {
  if (fight.status !== "finished" || (fight.end_reason ?? "decision") !== "decision") return null;
  if (fight.a_hp == null || fight.b_hp == null) return null;
  const n = RULES.maxTurns / 2;
  const hp = (v: number, max: number | null) => (max && max !== 140 ? `${v}/${max}` : `${v}`);
  const ah = hp(fight.a_hp, fight.a_max_hp), bh = hp(fight.b_hp, fight.b_max_hp);
  return fight.winner_id ? t("result.decisionWhy", { n, a: name(a), ah, b: name(b), bh }) : t("result.drawWhy", { n, ah });
}

export async function Result({ fight, a, b, viewerId, why }: { fight: Fight; a: Profile; b: Profile; viewerId: string; why?: string | null }) {
  const t = await getT();
  const winner = fight.winner_id === a.id ? a : fight.winner_id === b.id ? b : null;
  const banner = t(`res.${fight.end_reason ?? "decision"}`);
  const delta = (template: "res.blitz" | "res.respect", who: string, d: number) =>
    rich(t(template, { name: who, d: signed(d) }), [(s) => <>{s}</>, (s) => <strong className={d >= 0 ? "text-win" : "text-blood"}>{s}</strong>]);
  const practice = fight.mode === "house" || fight.mode === "ghost";
  const youWon = winner?.id === viewerId;
  const youLost = winner && winner.id !== viewerId && (a.id === viewerId || b.id === viewerId);
  return (
    <section aria-label={t("res.label")} className="card-game-lg relative overflow-hidden p-6 sm:p-8">
      <p
        className="display-pop text-[clamp(3rem,10vw,5.5rem)]"
        style={{ color: youLost ? "#ff3341" : youWon ? "#12a150" : "#000" }}
      >
        {banner}
      </p>
      {why ? <p className="mt-3 max-w-xl text-base font-bold">{why}</p> : null}
      <div className="mt-6 flex flex-wrap items-center gap-4">
        {winner ? (
          <>
            <FighterAvatar handle={winner.handle} face={winner.avatar_style} size={72} side={winner.id === a.id ? "p1" : "p2"} />
            <div>
              <p className="game text-sm text-muted">{t("res.winner")}</p>
              <p className="game text-3xl">{name(winner)}</p>
            </div>
          </>
        ) : (
          <p className="game text-3xl">{t("res.draw")}</p>
        )}
      </div>
      <div className="mt-6 flex flex-wrap gap-2">
        {fight.quick && fight.mode === "live" ? (
          <>
            <span className="chip px-3 py-1 text-sm">
              {delta("res.blitz", name(a), fight.blitz_delta_a ?? 0)}
            </span>
            <span className="chip px-3 py-1 text-sm">
              {delta("res.blitz", name(b), fight.blitz_delta_b ?? 0)}
            </span>
          </>
        ) : (
          <>
            <span className="chip px-3 py-1 text-sm">
              {delta("res.respect", name(a), fight.respect_delta_a ?? 0)}
            </span>
            {fight.mode !== "house" ? (
              <span className="chip px-3 py-1 text-sm">
                {delta("res.respect", fight.mode === "ghost" ? t("res.ghostOf", { name: name(b) }) : name(b), fight.respect_delta_b ?? 0)}
              </span>
            ) : null}
          </>
        )}
        {practice ? (
          <span className="chip bg-volt-soft px-3 py-1 text-sm">
            {fight.rated ? t("res.practice") : t("res.unrated")}
          </span>
        ) : (
          <span className="chip bg-bruise-soft px-3 py-1 text-sm">{t("res.bruises")}</span>
        )}
      </div>
      {fight.finished_at ? <p className="mt-4 text-sm text-muted">{t("res.ended", { ago: ago(t.locale, fight.finished_at) })}</p> : null}
    </section>
  );
}
