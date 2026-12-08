import Link from "next/link";
import { FighterAvatar } from "@/components/game-ui";
import { ago, name, signed } from "@/lib/format";
import type { Fight, Profile } from "@/lib/types";
import { getT } from "@/lib/i18n/server";

/** A fight as a match ticket: both portraits, the state, and what changed. */
export async function FightRow({
  fight,
  viewerId,
  people,
  note,
}: {
  fight: Fight;
  viewerId?: string;
  people: Map<string, Profile>;
  note?: React.ReactNode;
}) {
  const t = await getT();
  const a = people.get(fight.challenger_id);
  const b = people.get(fight.opponent_id);
  const viewerSide = fight.challenger_id === viewerId ? "a" : fight.opponent_id === viewerId ? "b" : null;
  const other = viewerSide === "a" ? b : viewerSide === "b" ? a : null;

  let result: React.ReactNode = null;
  let edge = "#c9d3e3";
  if (fight.status === "finished") {
    const delta = viewerSide === "a" ? fight.respect_delta_a : viewerSide === "b" ? fight.respect_delta_b : null;
    const won = viewerSide && fight.winner_id === viewerId;
    const drew = fight.winner_id === null;
    edge = viewerSide ? (won ? "#12a150" : drew ? "#c9d3e3" : "#ff3341") : "#c9d3e3";
    result = viewerSide ? (
      <span
        className="game rounded-md border-2 border-ink px-2 py-0.5 text-xs"
        style={{ background: won ? "#12a150" : drew ? "#fff" : "#ff3341", color: won || (!drew && !won) ? "#fff" : "#000" }}
      >
        {won ? t("row.win") : drew ? t("row.draw") : t("row.loss")}
        {delta !== null ? <span className="ml-1.5 tabular-nums">{signed(delta)}</span> : null}
      </span>
    ) : (
      <span className="text-sm font-bold text-muted">
        {fight.winner_id ? t("row.won", { name: name(people.get(fight.winner_id)) }) : t("row.draw")}
      </span>
    );
  } else if (fight.status === "active") {
    edge = "#ffd21f";
  }

  return (
    <li>
      <Link
        href={`/fights/${fight.id}`}
        className="card-game flex items-center gap-3 overflow-hidden py-2.5 pl-0 pr-3 transition-transform hover:-translate-y-0.5"
      >
        <span className="w-2 self-stretch" style={{ background: edge }} aria-hidden />
        <span className="flex -space-x-3">
          {a ? <FighterAvatar handle={a.handle} face={a.avatar_style} side="p1" size={40} /> : null}
          {b ? <FighterAvatar handle={b.handle} face={b.avatar_style} side="p2" size={40} /> : null}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold">
            {other
              ? t(fight.mode === "ghost" && other.id === fight.opponent_id ? "row.vsGhost" : "row.vs", { name: name(other) })
              : t("row.pair", { a: name(a), b: name(b) })}
          </span>
          <span className="block text-xs font-medium text-muted">
            {fight.mode !== "live" ? (
              <span className="mr-1 rounded border border-ink/40 px-1 font-bold text-ink">
                {{ house: t("row.sparring"), ghost: t("row.ghost"), card: t("row.card"), live: "" }[fight.mode]}
              </span>
            ) : null}
            {fight.status === "active" ? t("row.turn", { n: fight.current_round }) : ""}
            {ago(t.locale, fight.last_action_at)}
          </span>
        </span>
        {note}
        {result}
        {fight.status === "active" ? <span className="game text-xl" aria-hidden>›</span> : null}
      </Link>
    </li>
  );
}
