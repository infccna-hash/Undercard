import Link from "next/link";
import { FighterAvatar, MoveToken, RankBadge } from "@/components/game-ui";
import { HealthBar, StaminaBar } from "@/components/health-bar";
import { SkillChip } from "@/components/street-ui";
import { loadout } from "@/lib/game/engine";
import { RULES, fillNarration } from "@/lib/game/engine";
import { name, signed, timeAgo } from "@/lib/format";
import type { Fight, FightRound, Profile } from "@/lib/types";

/* Fight screen pieces: the HUD, the last exchange, and the result banner. */

export function Result({ fight, a, b, viewerId }: { fight: Fight; a: Profile; b: Profile; viewerId: string }) {
  const winner = fight.winner_id === a.id ? a : fight.winner_id === b.id ? b : null;
  const banner = {
    knockout: "K.O.!",
    decision: "Decision",
    double_knockout: "Double K.O.",
    forfeit: "Forfeit",
    towel: "Towel thrown",
  }[fight.end_reason ?? "decision"];
  const practice = fight.mode === "house" || fight.mode === "ghost";
  const youWon = winner?.id === viewerId;
  const youLost = winner && winner.id !== viewerId && (a.id === viewerId || b.id === viewerId);
  return (
    <section aria-label="Result" className="card-game-lg relative overflow-hidden p-6 sm:p-8">
      <p
        className="display-pop text-[clamp(3rem,10vw,5.5rem)]"
        style={{ color: youLost ? "#ff3341" : youWon ? "#12a150" : "#000" }}
      >
        {banner}
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        {winner ? (
          <>
            <FighterAvatar handle={winner.handle} face={winner.avatar_style} size={72} side={winner.id === a.id ? "p1" : "p2"} />
            <div>
              <p className="game text-sm text-muted">Winner</p>
              <p className="game text-3xl">{name(winner)}</p>
            </div>
          </>
        ) : (
          <p className="game text-3xl">Draw</p>
        )}
      </div>
      <div className="mt-6 flex flex-wrap gap-2">
        {fight.quick && fight.mode === "live" ? (
          <>
            <span className="chip px-3 py-1 text-sm">
              {name(a)} <strong className={(fight.blitz_delta_a ?? 0) >= 0 ? "text-win" : "text-blood"}>{signed(fight.blitz_delta_a ?? 0)}</strong> blitz rating
            </span>
            <span className="chip px-3 py-1 text-sm">
              {name(b)} <strong className={(fight.blitz_delta_b ?? 0) >= 0 ? "text-win" : "text-blood"}>{signed(fight.blitz_delta_b ?? 0)}</strong> blitz rating
            </span>
          </>
        ) : (
          <>
            <span className="chip px-3 py-1 text-sm">
              {name(a)} <strong className={(fight.respect_delta_a ?? 0) >= 0 ? "text-win" : "text-blood"}>{signed(fight.respect_delta_a ?? 0)}</strong> respect
            </span>
            {fight.mode !== "house" ? (
              <span className="chip px-3 py-1 text-sm">
                {fight.mode === "ghost" ? `${name(b)}'s ghost` : name(b)}{" "}
                <strong className={(fight.respect_delta_b ?? 0) >= 0 ? "text-win" : "text-blood"}>{signed(fight.respect_delta_b ?? 0)}</strong> respect
              </span>
            ) : null}
          </>
        )}
        {practice ? (
          <span className="chip bg-volt-soft px-3 py-1 text-sm">
            {fight.rated ? "Practice: quarter respect, not on your record" : "Unrated rematch"}
          </span>
        ) : (
          <span className="chip bg-bruise-soft px-3 py-1 text-sm">Both leave with bruises</span>
        )}
      </div>
      {fight.finished_at ? <p className="mt-4 text-sm text-muted">Ended {timeAgo(fight.finished_at)}</p> : null}
    </section>
  );
}
