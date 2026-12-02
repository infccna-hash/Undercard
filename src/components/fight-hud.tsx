import Link from "next/link";
import { FighterAvatar, MoveToken, RankBadge } from "@/components/game-ui";
import { HealthBar, StaminaBar } from "@/components/health-bar";
import { SkillChip } from "@/components/street-ui";
import { loadout } from "@/lib/game/engine";
import { RULES, fillNarration } from "@/lib/game/engine";
import { name, signed, timeAgo } from "@/lib/format";
import type { Fight, FightRound, Profile } from "@/lib/types";

/* Fight screen pieces: the HUD, the last exchange, and the result banner. */

export function Hud({
  fight,
  a,
  b,
  mySide,
  latest,
}: {
  fight: Fight;
  a: Profile;
  b: Profile;
  mySide: "a" | "b" | null;
  latest?: FightRound;
}) {
  const live = fight.status !== "pending" && fight.a_hp !== null;
  const center =
    fight.status === "active" ? (
      <>
        <span className="text-[0.65rem] font-bold text-muted">Round</span>
        <span className="game text-4xl leading-none">{fight.current_round}</span>
        <span className="text-[0.65rem] font-bold text-muted">of {RULES.maxRounds}</span>
      </>
    ) : fight.status === "finished" ? (
      <span className="game text-xl">{fight.end_reason === "knockout" ? "K.O." : "End"}</span>
    ) : (
      <span className="game text-3xl">VS</span>
    );

  return (
    <section aria-label="Fighters" className="card-game-lg overflow-hidden">
      <div className="grid grid-cols-1 items-start gap-y-5 p-4 sm:grid-cols-[1fr_auto_1fr] sm:gap-x-6 sm:p-6">
        <div className="min-w-0">
          <Corner profile={a} side="p1" isYou={mySide === "a"} skills={fight.a_skills} />
          {live ? (
            <div key={`a-${latest?.round}`} className={`mt-4 space-y-2 ${latest?.damage_to_a ? "land" : ""}`}>
              <HealthBar hp={fight.a_hp!} maxHp={fight.a_max_hp!} side="p1" label={`${name(a)} health`} />
              <StaminaBar stamina={fight.a_stamina!} side="p1" />
            </div>
          ) : null}
        </div>

        <div className="flex justify-center">
          <div
            className="flex size-20 flex-col items-center justify-center rounded-full border-[3px] border-ink bg-volt sm:size-24"
            style={{ boxShadow: "4px 4px 0 #000" }}
          >
            {center}
          </div>
        </div>

        <div className="min-w-0">
          <Corner
            profile={b}
            side="p2"
            isYou={mySide === "b"}
            skills={fight.b_skills}
            tag={fight.mode === "house" ? "House" : fight.mode === "ghost" ? "Ghost" : undefined}
          />
          {live ? (
            <div key={`b-${latest?.round}`} className={`mt-4 space-y-2 ${latest?.damage_to_b ? "land" : ""}`}>
              <HealthBar hp={fight.b_hp!} maxHp={fight.b_max_hp!} side="p2" label={`${name(b)} health`} />
              <StaminaBar stamina={fight.b_stamina!} side="p2" />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function Corner({
  profile,
  side,
  isYou,
  tag,
  skills = [],
}: {
  profile: Profile;
  side: "p1" | "p2";
  isYou: boolean;
  tag?: "House" | "Ghost";
  skills?: string[];
}) {
  const right = side === "p2";
  return (
    <div className={`flex items-center gap-3 ${right ? "flex-row-reverse text-right" : ""}`}>
      <span className={tag === "Ghost" ? "rounded-2xl opacity-60 outline-[3px] outline-dashed outline-offset-2 outline-ink/40" : ""}>
        <FighterAvatar handle={profile.handle} side={side} size={64} />
      </span>
      <div className="min-w-0">
        <div className={`flex flex-wrap items-center gap-1.5 ${right ? "justify-end" : ""}`}>
          <span
            className="game rounded-md border-2 border-ink px-1.5 text-[0.65rem] text-white"
            style={{ background: right ? "#ff3341" : "#1a8cff" }}
          >
            {right ? "P2" : "P1"}
          </span>
          {isYou ? <span className="chip bg-volt py-0 text-[0.65rem]">You</span> : null}
          {tag ? <span className="chip bg-paper py-0 text-[0.65rem]">{tag}</span> : null}
        </div>
        <Link href={`/fighters/${profile.handle}`} className="game mt-1 block truncate text-xl hover:text-p2 sm:text-2xl">
          {tag === "Ghost" ? `${name(profile)}'s ghost` : name(profile)}
        </Link>
        <div className={`mt-1 flex flex-wrap items-center gap-1 ${right ? "justify-end" : ""}`}>
          <RankBadge respect={profile.respect} size="sm" />
          {loadout(skills).map((sk) => <SkillChip key={sk} skill={sk} />)}
        </div>
      </div>
    </div>
  );
}

export function LastExchange({ round, a, b }: { round: FightRound; a: Profile; b: Profile }) {
  const dmg = Math.max(round.damage_to_a, round.damage_to_b);
  const word =
    round.exchange === "trade" ? "Trade!" : round.exchange === "standoff" ? "Standoff" : dmg >= 20 ? "Smash!" : "Hit!";
  const burstColor = round.exchange === "a" ? "#1a8cff" : round.exchange === "b" ? "#ff3341" : "#ffd21f";
  return (
    <section aria-label={`Round ${round.round} result`} className="card-game flex flex-wrap items-center gap-4 px-4 py-4 sm:flex-nowrap sm:px-6">
      <div className="flex items-center justify-center gap-3 max-sm:w-full">
        <MoveToken move={round.move_a} size={52} />
        <span
          key={round.round}
          className="slam game flex h-14 min-w-28 items-center justify-center px-3 text-xl text-white"
          style={{
            background: burstColor,
            clipPath: "polygon(8% 12%,30% 18%,40% 0,56% 16%,78% 4%,82% 26%,100% 30%,90% 50%,100% 72%,80% 76%,74% 100%,54% 84%,36% 98%,28% 78%,4% 86%,12% 62%,0 42%,14% 32%)",
            WebkitTextStroke: "1.5px #000",
            color: round.exchange === "trade" || round.exchange === "standoff" ? "#000" : "#fff",
          }}
        >
          {word}
        </span>
        <MoveToken move={round.move_b} size={52} />
      </div>
      <p className="relative min-w-0 basis-full rounded-xl border-[3px] border-ink bg-volt-soft px-4 py-2.5 font-medium sm:flex-1 sm:basis-auto">
        <span className="game mr-2 text-xs text-muted">R{round.round}</span>
        {fillNarration(round.narration, name(a), name(b))}
      </p>
    </section>
  );
}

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
            <FighterAvatar handle={winner.handle} size={72} side={winner.id === a.id ? "p1" : "p2"} />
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
        <span className="chip px-3 py-1 text-sm">
          {name(a)} <strong className={(fight.respect_delta_a ?? 0) >= 0 ? "text-win" : "text-blood"}>{signed(fight.respect_delta_a ?? 0)}</strong> respect
        </span>
        {fight.mode !== "house" ? (
          <span className="chip px-3 py-1 text-sm">
            {fight.mode === "ghost" ? `${name(b)}'s ghost` : name(b)}{" "}
            <strong className={(fight.respect_delta_b ?? 0) >= 0 ? "text-win" : "text-blood"}>{signed(fight.respect_delta_b ?? 0)}</strong> respect
          </span>
        ) : null}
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
