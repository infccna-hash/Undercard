import type { FightLabel, FightStory } from "@/lib/game/story";
import { storyPoints } from "@/lib/game/story";
import type { Side } from "@/lib/game/engine";
import type { Key } from "@/lib/i18n/dict";
import type { getT } from "@/lib/i18n/server";

type T = Awaited<ReturnType<typeof getT>>;

/** "Why it went this way": the finishing blow and the two or three things that decided the fight. */
export function FightStoryPanel({ story, side, names, t, explain, labels = [] }: { story: FightStory; side: Side; names: Record<Side, string>; t: T; explain: boolean; labels?: FightLabel[] }) {
  const other: Side = side === "a" ? "b" : "a";
  const act = (a: string) => t(`act.${a}` as Key);
  const points = explain ? storyPoints(story, side) : [];
  const f = story.finisher;
  return (
    <section aria-labelledby="story" className="card-game space-y-3 p-4">
      <h2 id="story" className="game text-lg">{t("story.title")}</h2>
      {labels.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {labels.map((l) => (
            <li key={l} className="game rounded-lg border-[2.5px] border-ink bg-ink px-2 py-0.5 text-sm text-volt" style={{ boxShadow: "2px 2px 0 #ffd21f" }}>
              {t(`label.${l}` as Key)}
            </li>
          ))}
        </ul>
      ) : null}
      {f ? (
        <p className="font-bold">
          {f.trap
            ? t("story.finisherTrap", { who: names[f.side === "a" ? "b" : "a"], turn: f.turn })
            : t("story.finisher", { who: names[f.side], action: act(f.action), n: f.damage, turn: f.turn })}
        </p>
      ) : null}
      <dl className="grid grid-cols-2 gap-2 text-sm">
        {([side, other] as Side[]).map((s) => (
          <div key={s} className={`rounded-xl border-[2.5px] border-ink p-2 ${s === "a" ? "bg-p1-soft" : "bg-p2-soft"}`}>
            <dt className="truncate font-bold">{names[s]}</dt>
            <dd className="text-xs font-semibold">
              {t("story.dealt", { n: story[s].dealt, hits: story[s].hits })}
              {story.startHp[s] < Math.max(story.startHp.a, story.startHp.b) ? <span className="block text-blood">{t("story.started", { n: story.startHp[s] })}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
      {points.length ? (
        <ul className="space-y-1.5">
          {points.map((p) => (
            <li key={p.key} className="flex gap-2 text-sm font-medium">
              <span aria-hidden className="mt-1.5 inline-block size-2.5 shrink-0 rotate-45 rounded-[2px] border-[1.5px] border-ink bg-volt" />
              <span>{t(p.key as Key, { ...p.vars, action: typeof p.vars.action === "string" ? act(p.vars.action) : "", them: p.vars.them ?? "", who: names[other] })}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
