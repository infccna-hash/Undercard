import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getT } from "@/lib/i18n/server";
import { solveRow, streakOf } from "@/lib/game/daily-puzzle";
import { fightNight, getRival, morningReport } from "@/lib/daily";
import { profilesById } from "@/lib/queries";
import { panelOpen, type PanelKey } from "@/lib/game/first-night";
import { loadDeeds } from "@/lib/game/first-night-load";
import { heldBy } from "@/lib/game/racks";
import { grudgeStatus } from "@/lib/game/grudges";
import { name } from "@/lib/format";
import { MorningReport, RivalCard, TonightCard } from "@/components/daily-panels";
import { RackStrip } from "@/components/rack-ui";
import type { Item, Profile } from "@/lib/types";

/**
 * Today, at the top of the wall: what happened while you were away and what's
 * worth doing now. It took over the daily half of the old dashboard (morning
 * report, the puzzle, tonight's card, your rival and your grudge match with
 * them, your rack pieces); the fight
 * lists went to the Floor. Panels keep their First Night guards (PANELS).
 */
export async function TodayBox({ supabase, me }: { supabase: SupabaseClient; me: Profile }) {
  const t = await getT();
  const [night, rival, report, puzzleRow, puzzleStreak, { data: myItems }] = await Promise.all([
    loadDeeds(me),
    getRival(supabase, me),
    morningReport(supabase, me),
    solveRow(me.id),
    streakOf(me.id),
    supabase.from("items").select("*").eq("owner_id", me.id),
  ]);
  const show = (key: PanelKey) => panelOpen(key, night.deeds, night.marks);
  const showRival = !!rival && show("rival");
  const [tonight, grudge] = await Promise.all([
    show("tonight") ? fightNight(supabase, me, rival) : Promise.resolve(null),
    showRival && !rival!.rival.is_house ? grudgeStatus(me.id, rival!.rival.id) : Promise.resolve(null),
  ]);
  const reportPeople = report.empty ? new Map<string, Profile>() : await profilesById(supabase, report.ghostFights.map((f) => f.challenger_id));
  const rack = heldBy((myItems ?? []) as Item[], me.id);
  const { data: rackFighters } = rack.length
    ? await supabase.from("profiles").select("*").in("handle", [...new Set(rack.map((i) => i.fighter_handle))])
    : { data: [] };
  const rackNames = new Map(((rackFighters ?? []) as Profile[]).map((p) => [p.handle, name(p)]));
  const puzzleDone = !!puzzleRow?.solved_at;

  const anything = !report.empty || show("puzzle") || (!me.style && show("style")) || !!tonight || showRival || rack.length > 0;
  if (!anything) return null;

  return (
    <section aria-labelledby="today" className="space-y-4">
      <h2 id="today" className="panel">Today</h2>
      {!report.empty ? <MorningReport report={report} reportPeople={reportPeople} me={me} /> : null}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
        {show("puzzle") ? (
          <Link href="/puzzle" className={`card-game flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:-translate-y-0.5 ${puzzleDone ? "" : "bg-volt-soft"}`}>
            <span className="game text-base">{puzzleDone ? t("puzzle.done") : t("puzzle.cta")}</span>
            {puzzleStreak ? <span className="chip bg-volt">{t("puzzle.streak", { n: puzzleStreak })}</span> : null}
          </Link>
        ) : null}
        {!me.style && show("style") ? (
          <Link href="/settings" className="card-game block px-4 py-3 hover:-translate-y-0.5">
            <span className="game block text-base">{t("style.title")}</span>
            <span className="text-sm font-medium">{t("style.hint")}</span>
          </Link>
        ) : null}
      </div>
      {tonight ? <TonightCard night={tonight} /> : null}
      {rival && showRival ? <RivalCard rival={rival} me={me} grudge={grudge} /> : null}
      <RackStrip items={rack} fighters={rackNames} t={t} />
    </section>
  );
}
