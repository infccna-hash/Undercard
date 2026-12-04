import Link from "next/link";
import type { Key, Locale } from "@/lib/i18n/dict";
import { pieceState, type RackDrop } from "@/lib/game/racks";
import type { Item } from "@/lib/types";

type T = (key: Key, vars?: Record<string, string | number>) => string;
interface Holder { handle: string; label: string }

const dateIn = (locale: Locale, iso: string | null) =>
  iso ? new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso)) : "";

/** One piece on a house fighter's card in the Basement, as it stands before you fight. */
export function RackPiece({ item, viewerId, holder, t }: { item: Item; viewerId: string; holder: Holder | null; t: T & { locale: Locale } }) {
  const state = pieceState(item, viewerId);
  const look =
    state === "mine"
      ? "border-ink bg-volt-soft"
      : state === "held"
        ? "border-ink/30 bg-paper text-ink/60"
        : state === "retired"
          ? "border-ink/20 bg-paper text-ink/40"
          : "border-dashed border-ink/50 bg-card";
  return (
    <li className={`rounded-lg border-2 px-2 py-1.5 text-xs ${look}`} data-state={state}>
      <p className="flex items-baseline justify-between gap-2">
        <span className="font-bold leading-tight">{item.name}</span>
        <span className="shrink-0 font-bold" aria-label={t(`rack.tier.${item.tier}` as Key)} title={t(`rack.tier.${item.tier}` as Key)}>
          {"★".repeat(item.tier)}
        </span>
      </p>
      <p className="mt-0.5 font-medium text-ink/70">{item.blurb}</p>
      <p className="mt-1 font-bold">
        {state === "free" ? (
          t("rack.free", { stars: "★".repeat(item.tier) })
        ) : state === "mine" ? (
          <span className="text-win">{t("rack.mine", { date: dateIn(t.locale, item.earned_at) })}</span>
        ) : state === "retired" ? (
          t("rack.retired")
        ) : holder ? (
          <Link href={`/fighters/${holder.handle}`} className="underline decoration-2 underline-offset-2">
            {t("rack.held", { name: holder.label })}
          </Link>
        ) : (
          t("rack.held", { name: "?" })
        )}
      </p>
    </li>
  );
}

/** The result panel's line about the rack: what this win took, or honestly, that it took nothing. */
export function RackDropPanel({ drop, fighter, holder, t }: { drop: RackDrop; fighter: string; holder: Holder | null; t: T }) {
  const bg = drop.kind === "won" ? "#ffd21f" : drop.kind === "taken" ? "#f3f3f3" : "#fff";
  return (
    <section className="card-game p-4" style={{ background: bg }} aria-labelledby="rack-drop" data-drop={drop.kind}>
      <p id="rack-drop" className="text-xs font-bold uppercase tracking-wide">
        {t("rack.drop.label")} · {"★".repeat(drop.item.tier)} {t(`rack.tier.${drop.item.tier}` as Key)}
      </p>
      {drop.kind === "won" ? (
        <>
          <p className="game mt-1 text-xl">{t("rack.drop.won", { piece: drop.item.name })}</p>
          <p className="mt-1 text-sm font-medium">{t("rack.drop.wonSub", { fighter })}</p>
          <p className="mt-2 text-sm italic">{drop.item.blurb}</p>
        </>
      ) : drop.kind === "taken" ? (
        <>
          <p className="game mt-1 text-xl">
            {holder ? (
              <Link href={`/fighters/${holder.handle}`} className="underline decoration-2 underline-offset-4">
                {t("rack.drop.taken", { holder: holder.label })}
              </Link>
            ) : (
              t("rack.drop.taken", { holder: "?" })
            )}
          </p>
          <p className="mt-1 text-sm font-medium">{t("rack.drop.takenSub", { piece: drop.item.name, fighter })}</p>
        </>
      ) : (
        <p className="mt-1 font-bold">{t("rack.drop.already", { piece: drop.item.name, fighter })}</p>
      )}
    </section>
  );
}

/** The dashboard strip: pieces this fighter holds, newest first. One line when there are none. */
export function RackStrip({ items, fighters, t }: { items: Item[]; fighters: Map<string, string>; t: T & { locale: Locale } }) {
  return (
    <section className="card-game p-4" aria-labelledby="rack-strip">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="rack-strip" className="game text-lg">{t("rack.strip.title")}</h2>
        <Link href="/racks" className="text-xs font-bold underline decoration-2 underline-offset-2">{t("rack.strip.all")}</Link>
      </div>
      {items.length === 0 ? (
        <p className="mt-2 text-sm font-medium text-muted">{t("rack.strip.empty")}</p>
      ) : (
        <ul className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {items.map((i) => (
            <li key={i.slug} className="w-44 shrink-0 rounded-lg border-2 border-ink bg-volt-soft px-2 py-1.5 text-xs">
              <p className="flex items-baseline justify-between gap-2">
                <span className="font-bold leading-tight">{i.name}</span>
                <span className="shrink-0 font-bold">{"★".repeat(i.tier)}</span>
              </p>
              <p className="mt-0.5 font-medium text-ink/70">
                {t("rack.strip.from", { fighter: fighters.get(i.fighter_handle) ?? i.fighter_handle })} · {dateIn(t.locale, i.earned_at)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
