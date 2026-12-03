import type { FightReview, Grade } from "@/lib/game/review";
import type { Action } from "@/lib/game/engine";
import type { Key } from "@/lib/i18n/dict";
import type { getT } from "@/lib/i18n/server";

type T = Awaited<ReturnType<typeof getT>>;

const GRADE_STYLE: Record<Grade, string> = {
  best: "bg-volt text-ink",
  good: "bg-paper text-ink",
  inaccuracy: "bg-amber-200 text-ink",
  mistake: "bg-orange-400 text-ink",
  blunder: "bg-blood text-white",
  missed_win: "bg-p2 text-white",
  trapped: "bg-ink text-white",
};
const ORDER: Grade[] = ["best", "good", "inaccuracy", "mistake", "blunder", "missed_win", "trapped"];
const plan = (t: T, p: readonly Action[]) => p.map((a) => t(`act.${a}` as Key)).join(" + ");

/** The engine's verdict on each of your turns, on the finished fight page. */
export function FightReviewPanel({ review, t }: { review: FightReview; t: T }) {
  if (!review.turns.length) {
    return (
      <section className="card-game p-4">
        <h2 className="game text-lg">{t("review.title")}</h2>
        <p className="text-sm font-medium text-muted">{t("review.none")}</p>
      </section>
    );
  }
  const key = review.turns.filter((r) => ["blunder", "mistake", "missed_win"].includes(r.grade)).sort((x, y) => y.loss - x.loss).slice(0, 3);
  return (
    <section className="card-game space-y-4 p-4" aria-labelledby="review">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id="review" className="game text-lg">{t("review.title")}</h2>
          <p className="max-w-prose text-sm font-medium text-muted">{t("review.intro", { d: review.depth })}</p>
        </div>
        <p className="text-end">
          <span className="display-pop block text-5xl leading-none">{review.accuracy}</span>
          <span className="text-xs font-bold">{t("review.accuracy")}</span>
        </p>
      </div>

      <ul className="flex flex-wrap gap-1.5" aria-label={t("review.accuracy")}>
        {ORDER.filter((g) => review.counts[g]).map((g) => (
          <li key={g} className={`rounded-lg border-2 border-ink px-2 py-0.5 text-xs font-bold ${GRADE_STYLE[g]}`}>
            {t(`review.${g}` as Key)} × {review.counts[g]}
          </li>
        ))}
      </ul>

      {key.length ? (
        <div className="space-y-2">
          <h3 className="game text-base">{t("review.keyMoments")}</h3>
          {key.map((r) => (
            <div key={r.turn} className="rounded-xl border-[3px] border-ink p-3">
              <p className="text-sm font-bold">
                <span className={`me-2 rounded border-2 border-ink px-1.5 text-xs ${GRADE_STYLE[r.grade]}`}>{t(`review.${r.grade}` as Key)}</span>
                {t("review.turn", { n: r.turn })}: {plan(t, r.played)}
              </p>
              <p className="mt-1 text-sm font-semibold text-bruise">{t("review.better", { p: plan(t, r.best) })}</p>
            </div>
          ))}
        </div>
      ) : null}

      <details>
        <summary className="cursor-pointer text-sm font-bold underline decoration-2 underline-offset-4">{t("review.allTurns")}</summary>
        <ol className="mt-2 divide-y-2 divide-ink/10">
          {review.turns.map((r) => (
            <li key={r.turn} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1.5 text-sm">
              <span className="w-16 shrink-0 font-bold text-muted">{t("review.turn", { n: r.turn })}</span>
              <span className={`rounded border-2 border-ink px-1.5 text-xs font-bold ${GRADE_STYLE[r.grade]}`}>{t(`review.${r.grade}` as Key)}</span>
              <span className="min-w-0 font-semibold">{plan(t, r.played)}</span>
              {r.grade !== "best" && r.grade !== "trapped" ? <span className="text-muted">· {t("review.better", { p: plan(t, r.best) })}</span> : null}
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
