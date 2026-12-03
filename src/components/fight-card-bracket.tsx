import Link from "next/link";
import { FighterAvatar } from "@/components/game-ui";
import { name } from "@/lib/format";
import type { FightCard, FightCardMatch, Profile } from "@/lib/types";

const ROUND_NAMES: Record<number, string[]> = {
  4: ["Semifinals", "Final"],
  8: ["Quarterfinals", "Semifinals", "Final"],
};

/** The week's bracket, one column per round. */
export function FightCardBracket({
  card,
  matches,
  people,
}: {
  card: FightCard;
  matches: FightCardMatch[];
  people: Map<string, Profile>;
}) {
  const roundsTotal = card.size === 8 ? 3 : 2;
  const columns = Array.from({ length: roundsTotal }, (_, i) => i + 1);
  const champion = card.champion_id ? people.get(card.champion_id) : null;

  return (
    <div className="space-y-4">
      {champion ? (
        <div className="card-game flex items-center gap-4 p-4" style={{ background: "#ffd21f" }}>
          <FighterAvatar handle={champion.handle} face={champion.avatar_style} size={56} />
          <div>
            <p className="game text-xs">This week&apos;s champion</p>
            <p className="game text-2xl">{name(champion)}</p>
          </div>
        </div>
      ) : null}
      <div className="grid gap-4 overflow-x-auto pb-2" style={{ gridTemplateColumns: `repeat(${roundsTotal}, minmax(12rem, 1fr))` }}>
        {columns.map((round) => {
          const slots = card.size / 2 ** round;
          return (
            <div key={round} className="flex flex-col justify-around gap-4">
              <p className="game text-xs text-muted">{ROUND_NAMES[card.size][round - 1]}</p>
              {Array.from({ length: slots }, (_, slot) => {
                const m = matches.find((x) => x.round === round && x.slot === slot);
                return <MatchBox key={slot} match={m} people={people} />;
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MatchBox({ match, people }: { match?: FightCardMatch; people: Map<string, Profile> }) {
  const row = (id: string | null | undefined, seed: number | null | undefined) => {
    const p = id ? people.get(id) : null;
    const won = match?.winner_id && match.winner_id === id;
    const lost = match?.winner_id && match.winner_id !== id;
    return (
      <div className={`flex items-center gap-2 px-2.5 py-1.5 ${won ? "bg-volt-soft" : ""} ${lost ? "opacity-50" : ""}`}>
        <span className="game w-4 text-center text-xs text-muted">{seed ?? ""}</span>
        {p ? <FighterAvatar handle={p.handle} face={p.avatar_style} size={26} /> : <span className="size-[26px] rounded-md border-2 border-dashed border-ink/30" />}
        <span className={`min-w-0 flex-1 truncate text-sm ${won ? "font-bold" : "font-medium"}`}>{p ? name(p) : "To be decided"}</span>
        {won ? <span className="game text-xs text-win">W</span> : null}
      </div>
    );
  };
  const body = (
    <div className="card-game divide-y-2 divide-ink/10 overflow-hidden">
      {row(match?.a_id, match?.seed_a)}
      {row(match?.b_id, match?.seed_b)}
    </div>
  );
  return match?.fight_id ? (
    <Link href={`/fights/${match.fight_id}`} className="block transition-transform hover:-translate-y-0.5">{body}</Link>
  ) : (
    body
  );
}
