import Link from "next/link";
import { expireChallenges } from "@/lib/game/safety";
import { getT } from "@/lib/i18n/server";
import { DashboardLive } from "@/components/dashboard-live";
import { BlitzFinder } from "@/components/blitz-finder";
import { solveRow, streakOf } from "@/lib/game/daily-puzzle";
import { FighterPicker } from "@/components/fighter-picker";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FightRow } from "@/components/fight-row";
import { FighterAvatar, RankBadge, RankProgress } from "@/components/game-ui";
import { BruiseMeter, HealingTimer } from "@/components/health-bar";
import { RegularsPanel } from "@/components/regulars-panel";
import { regularsOf } from "@/lib/game/regulars";
import { healingTimes } from "@/lib/game/engine";
import { cancel, challenge, decline } from "@/app/actions/fights";
import { MorningReport, RivalCard, TonightCard } from "@/components/daily-panels";
import { LoreCard } from "@/components/cult-ui";
import { LiveNow, OnlineNow, RuleBanner, SeasonCard } from "@/components/retention-panels";
import { onlineFighters } from "@/lib/game/presence";
import { seasonOf, seasonStandings } from "@/lib/game/seasons";
import { currentRule } from "@/lib/game/fight-service";
import type { Fight as LiveFight } from "@/lib/types";
import { LORE_PAGES, orderRank } from "@/lib/cult";
import { FirstNightTop } from "@/components/first-night-ui";
import { panelOpen, type PanelKey } from "@/lib/game/first-night";
import { loadDeeds } from "@/lib/game/first-night-load";
import { fightNight, getRival, morningReport } from "@/lib/daily";
import { requireFighter } from "@/lib/auth";
import { maxHpFor, healBruises } from "@/lib/game/engine";
import { name } from "@/lib/format";
import { fightsFor, lockedInFightIds, profilesById } from "@/lib/queries";
import { currentWeekStart } from "@/lib/week";
import type { Assignment, Chapter, ChronicleEntry, Item, Profile } from "@/lib/types";
import { heldBy } from "@/lib/game/racks";
import { RackStrip } from "@/components/rack-ui";

export const metadata: Metadata = { title: "Fights" };

export default async function Dashboard() {
  const { supabase, profile: me } = await requireFighter();
  await expireChallenges(); // closes challenges nobody answered (also runs from cron)
  const healing = healingTimes(me.bruises, me.bruises_at);
  const t = await getT();
  const regulars = await regularsOf(me.id);
  const { data: myItems } = await supabase.from("items").select("*").eq("owner_id", me.id);
  const rack = heldBy((myItems ?? []) as Item[], me.id);
  const { data: rackFighters } = rack.length
    ? await supabase.from("profiles").select("*").in("handle", [...new Set(rack.map((i) => i.fighter_handle))])
    : { data: [] };
  const rackNames = new Map(((rackFighters ?? []) as Profile[]).map((p) => [p.handle, name(p)]));
  const [puzzleRow, puzzleStreak] = await Promise.all([solveRow(me.id), streakOf(me.id)]);
  const puzzleDone = !!puzzleRow?.solved_at;

  // Your ghost's fights belong in the morning report, not in your fight lists.
  const fights = (await fightsFor(supabase, me.id)).filter((f) => !(f.mode === "ghost" && f.opponent_id === me.id));
  const rival = await getRival(supabase, me);
  const [night, report] = await Promise.all([fightNight(supabase, me, rival), morningReport(supabase, me)]);
  const reportPeople = await profilesById(supabase, report.ghostFights.map((f) => f.challenger_id));
  const [people, locked, chapterRes, assignmentRes] = await Promise.all([
    profilesById(supabase, fights.flatMap((f) => [f.challenger_id, f.opponent_id])),
    lockedInFightIds(supabase, fights, me.id),
    supabase.from("chapter_members").select("chapters(*)").eq("user_id", me.id).maybeSingle(),
    supabase.from("assignments").select("*").eq("week_start", currentWeekStart()).maybeSingle<Assignment>(),
  ]);
  const chapter = (chapterRes.data?.chapters ?? null) as unknown as Chapter | null;
  const [{ count: pageCount }, { count: scarCount }, { data: latestLine }] = await Promise.all([
    supabase.from("lore_unlocks").select("page", { count: "exact", head: true }).eq("user_id", me.id),
    supabase.from("scars").select("kind", { count: "exact", head: true }).eq("user_id", me.id),
    supabase.from("chronicle").select("*").order("created_at", { ascending: false }).limit(1).maybeSingle<ChronicleEntry>(),
  ]);
  const season = seasonOf();
  const [online, standings, { data: liveData }] = await Promise.all([
    onlineFighters(me.id),
    seasonStandings(season, 200),
    supabase
      .from("fights")
      .select("*")
      .eq("status", "active")
      .in("mode", ["live", "card"])
      .gt("last_action_at", new Date(Date.now() - 6 * 3_600_000).toISOString())
      .order("last_action_at", { ascending: false })
      .limit(12),
  ]);
  const live = ((liveData ?? []) as LiveFight[]).filter((f) => f.challenger_id !== me.id && f.opponent_id !== me.id).slice(0, 4);
  const livePeople = await profilesById(supabase, live.flatMap((f) => [f.challenger_id, f.opponent_id]));
  const myPlace = standings.findIndex((s) => s.user_id === me.id);
  const mySeason = myPlace >= 0 ? standings[myPlace] : null;
  const rule = currentRule();
  const dow = (new Date().getUTCDay() + 6) % 7;
  const standing = orderRank({
    fought: (pageCount ?? 0) > 0 || fights.some((f) => f.status === "finished"),
    scars: scarCount ?? 0,
    wins: me.wins,
    legend: !!me.legend_at,
  });
  const assignment = assignmentRes.data;
  const { data: done } = assignment
    ? await supabase
        .from("assignment_completions")
        .select("user_id")
        .eq("assignment_id", assignment.id)
        .eq("user_id", me.id)
        .maybeSingle()
    : { data: null };

  const active = fights.filter((f) => f.status === "active");
  const yourMove = active.filter((f) => !locked.has(f.id));
  const theirMove = active.filter((f) => locked.has(f.id));
  const incoming = fights.filter((f) => f.status === "pending" && f.opponent_id === me.id);
  const outgoing = fights.filter((f) => f.status === "pending" && f.challenger_id === me.id);
  const recent = fights.filter((f) => f.status === "finished").slice(0, 8);

  // A new fighter sees only the panels they can use yet (lib/game/first-night.ts PANELS).
  const firstNight = await loadDeeds(me);
  const show = (key: PanelKey) => panelOpen(key, firstNight.deeds, firstNight.marks);

  const bruises = healBruises(me.bruises, (Date.now() - new Date(me.bruises_at).getTime()) / 3_600_000);

  return (
    <div className="space-y-10">
      <FirstNightTop me={me} />
      {/* Player card */}
      <header className="card-game-lg grid gap-6 overflow-hidden p-5 sm:grid-cols-[auto_1fr] sm:p-6 lg:grid-cols-[auto_1fr_17rem]">
        <div className="relative w-fit">
          <FighterAvatar handle={me.handle} face={me.avatar_style} size={112} />
          <span className="absolute -bottom-2 left-1/2 -translate-x-1/2">
            <RankBadge respect={me.respect} />
          </span>
        </div>
        <div className="min-w-0">
          <h1 className="display-pop break-words text-5xl sm:text-6xl">{name(me)}</h1>
          <p className="mt-2 font-bold text-muted">@{me.handle}</p>
          <dl className="mt-4 flex flex-wrap gap-2">
            <Stat label="Wins" value={me.wins} color="#12a150" />
            <Stat label="Losses" value={me.losses} color="#ff3341" />
            <Stat label="Draws" value={me.draws} color="#c9d3e3" dark />
          </dl>
        </div>
        {show("record") ? (
        <div className="space-y-4 sm:col-span-2 lg:col-span-1">
          <div>
            <p className="text-xs font-bold text-muted">Respect</p>
            <p className="game text-4xl leading-none tabular-nums">{me.respect}</p>
          </div>
          <RankProgress respect={me.respect} />
          <div>
            <p className="mb-1.5 text-xs font-bold text-muted">Bruises: {maxHpFor(bruises)} max health</p>
            <BruiseMeter bruises={bruises} />
            {healing ? <HealingTimer nextMs={healing.nextMs} allMs={healing.allMs} /> : null}
          </div>
        </div>
        ) : null}
      </header>

      {!report.empty ? <MorningReport report={report} reportPeople={reportPeople} me={me} /> : null}

      <DashboardLive userId={me.id} />
      {show("rule") ? <RuleBanner rule={rule} endsInDays={7 - dow} /> : null}

      {show("blitz") ? <BlitzFinder /> : null}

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

      {show("regulars") ? <RegularsPanel regulars={regulars} /> : null}

      <RackStrip items={rack} fighters={rackNames} t={t} />

      {night && show("tonight") ? <TonightCard night={night} /> : null}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-10">
          {show("live") ? <LiveNow fights={live} people={livePeople} /> : null}

          <section aria-labelledby="your-move">
            <h2 id="your-move" className="panel">
              Your move
              {yourMove.length ? (
                <span className="rounded-md bg-p2 px-1.5 text-sm text-white">{yourMove.length}</span>
              ) : null}
            </h2>
            {yourMove.length ? (
              <ul className="space-y-3">{yourMove.map((f) => <FightRow key={f.id} fight={f} viewerId={me.id} people={people} />)}</ul>
            ) : (
              <p className="card-game p-4 font-medium text-muted">
                Nobody is waiting on you. Call someone out, or <Link href="/gym" className="btn-link text-ink">spar in The Basement</Link>.
              </p>
            )}
          </section>

          {incoming.length ? (
            <section aria-labelledby="incoming">
              <h2 id="incoming" className="panel">Called out</h2>
              <ul className="space-y-3">
                {incoming.map((f) => {
                  const from = people.get(f.challenger_id);
                  return (
                    <li key={f.id} className="card-game flex flex-wrap items-center gap-3 border-p2 p-3" style={{ background: "#ffe0e3" }}>
                      {from ? <FighterAvatar handle={from.handle} face={from.avatar_style} side="p2" size={48} /> : null}
                      <span className="min-w-0 flex-1">
                        <Link href={`/fighters/${from?.handle}`} className="game block truncate text-lg hover:text-p2">
                          {name(from)}
                        </Link>
                        <span className="flex items-center gap-2 text-sm font-medium">
                          wants a fight {from ? <RankBadge respect={from.respect} size="sm" /> : null}
                        </span>
                      </span>
                      <span className="flex gap-2">
                        <Link href={`/fights/${f.id}`} className="game rounded-md border-2 border-ink bg-volt px-3 py-1 text-base font-bold hover:bg-volt/80">
                          {t("button.reviewAccept")}
                        </Link>
                        <ActionForm action={decline}>
                          <input type="hidden" name="fight_id" value={f.id} />
                          <SubmitButton variant="quiet" pending="…">Decline</SubmitButton>
                        </ActionForm>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {theirMove.length ? (
            <section aria-labelledby="waiting">
              <h2 id="waiting" className="panel">Waiting on them</h2>
              <ul className="space-y-3">{theirMove.map((f) => <FightRow key={f.id} fight={f} viewerId={me.id} people={people} />)}</ul>
            </section>
          ) : null}

          {outgoing.length ? (
            <section aria-labelledby="outgoing">
              <h2 id="outgoing" className="panel">Challenges sent</h2>
              <ul className="space-y-3">
                {outgoing.map((f) => {
                  const to = people.get(f.opponent_id);
                  return (
                    <li key={f.id} className="card-game flex flex-wrap items-center gap-3 p-3">
                      {to ? <FighterAvatar handle={to.handle} face={to.avatar_style} side="p2" size={40} /> : null}
                      <span className="min-w-0 flex-1 font-medium">
                        Waiting for <span className="font-bold">{name(to)}</span> to accept
                      </span>
                      <ActionForm action={cancel}>
                        <input type="hidden" name="fight_id" value={f.id} />
                        <SubmitButton variant="quiet" pending="…" className="px-3 py-1.5 text-sm">Withdraw</SubmitButton>
                      </ActionForm>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="recent">
            <h2 id="recent" className="panel">Recent fights</h2>
            {recent.length ? (
              <ul className="space-y-3">{recent.map((f) => <FightRow key={f.id} fight={f} viewerId={me.id} people={people} />)}</ul>
            ) : (
              <p className="card-game p-4 font-medium text-muted">No finished fights yet.</p>
            )}
          </section>
        </div>

        <aside className="min-w-0 space-y-8">
          {show("online") ? <OnlineNow fighters={online} /> : null}

          {rival && show("rival") ? <RivalCard rival={rival} me={me} /> : null}

          {show("season") ? (
          <SeasonCard
            label={season.label.split(" ")[0]}
            place={myPlace >= 0 ? myPlace + 1 : null}
            gained={mySeason?.gained ?? 0}
            fights={mySeason?.fights ?? 0}
            daysLeft={Math.max(1, Math.ceil((season.end.getTime() - Date.now()) / 86_400_000))}
          />
          ) : null}

          {show("lore") ? (
          <LoreCard
            pages={pageCount ?? 0}
            total={LORE_PAGES.length}
            standing={standing}
            vowed={!!me.vow}
            latest={latestLine ?? null}
            handle={me.handle}
          />
          ) : null}

          {show("callout") ? (
          <section aria-labelledby="call-out" className="card-game relative z-20">
            <h2 id="call-out" className="game rounded-t-[13px] border-b-[3px] border-ink bg-p2 px-4 py-2.5 text-lg text-white">{t("callout.title")}</h2>
            <ActionForm action={challenge} className="space-y-3 p-4">
              <label htmlFor="handle" className="label">{t("callout.label")}</label>
              <FighterPicker id="handle" />
              {show("mindgames") ? (
              <label className="flex items-start gap-2 text-sm font-semibold">
                <input type="checkbox" name="mindgames" className="mt-0.5 size-4 accent-[#7a3ff2]" />
                <span>{t("mind.option")}</span>
              </label>
              ) : null}
              <SubmitButton className="w-full" pending={t("callout.sending")}>{t("callout.send")}</SubmitButton>
              <Link href="/fighters" className="block text-center text-sm font-bold underline decoration-2 underline-offset-4 hover:text-p2">{t("callout.browse")}</Link>
            </ActionForm>
          </section>
          ) : null}

          {show("chapter") ? (
          <section aria-labelledby="chapter">
            <h2 id="chapter" className="panel">Chapter</h2>
            <div className="card-game p-4">
              {chapter ? (
                <>
                  <Link href={`/chapters/${chapter.slug}`} className="game block text-xl hover:text-p2">
                    {chapter.name}
                  </Link>
                  {chapter.motto ? <p className="mt-1 text-sm font-medium text-muted">{chapter.motto}</p> : null}
                </>
              ) : (
                <p className="font-medium text-muted">
                  You&apos;re fighting solo. <Link href="/chapters" className="btn-link text-ink">Start or join a chapter</Link>
                </p>
              )}
            </div>
          </section>
          ) : null}

          {show("assignment") ? (
          <section aria-labelledby="assignment">
            <h2 id="assignment" className="panel">This week</h2>
            <div className="card-game p-4" style={{ background: "#fff4c2" }}>
              {assignment ? (
                <>
                  <p className="game text-lg leading-tight">{assignment.title}</p>
                  <p className="mt-1.5 text-sm font-medium">{assignment.body}</p>
                  <p className="mt-3 text-sm">
                    {done ? (
                      <span className="chip bg-win text-white">Done</span>
                    ) : (
                      <Link href="/assignments" className="btn-link">Check it off for +{assignment.respect_reward}</Link>
                    )}
                  </p>
                </>
              ) : (
                <p className="font-medium text-muted">No assignment posted this week.</p>
              )}
            </div>
          </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function Stat({ label, value, color, dark }: { label: string; value: number; color: string; dark?: boolean }) {
  return (
    <div className="min-w-20 rounded-xl border-[3px] border-ink px-3 py-1.5" style={{ background: color, boxShadow: "3px 3px 0 #000" }}>
      <dt className={`text-[0.65rem] font-bold ${dark ? "text-ink" : "text-white"}`}>{label}</dt>
      <dd className={`game text-2xl leading-none tabular-nums ${dark ? "text-ink" : "text-white"}`}>{value}</dd>
    </div>
  );
}
