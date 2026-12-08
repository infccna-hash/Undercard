import Link from "next/link";
import type { Metadata } from "next";
import { requireFighter } from "@/lib/auth";
import { fightsFor, lockedInFightIds, profilesById } from "@/lib/queries";
import { FightRow } from "@/components/fight-row";
import { FighterAvatar } from "@/components/game-ui";
import { HealthBar } from "@/components/health-bar";
import { ago, name } from "@/lib/format";
import { BUSINESS_DAYS, CLOSER_DEFICIT, cornerBoard, deficitOf, isWalkout, ringsideOrder, walkerOf } from "@/lib/game/floor";
import { businessFor } from "@/lib/game/business";
import { boardOf } from "@/lib/game/board";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { finishIt } from "@/app/actions/floor";
import { cancel, challenge, decline } from "@/app/actions/fights";
import { DashboardLive } from "@/components/dashboard-live";
import { BlitzFinder } from "@/components/blitz-finder";
import { FighterPicker } from "@/components/fighter-picker";
import { expireChallenges } from "@/lib/game/safety";
import { panelOpen } from "@/lib/game/first-night";
import { loadDeeds } from "@/lib/game/first-night-load";
import { getT } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";
import type { Fight, Profile } from "@/lib/types";

type T = Awaited<ReturnType<typeof getT>>;

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("floor.title") };
}

/**
 * The Floor: where you start fights and every fight of yours lives. A way in
 * (Blitz, a call-out), yours (who's waiting on whom, challenges both ways,
 * recent results), then everyone else's live fights to watch and call, then
 * the real fights someone walked out of this week. It took over the fight
 * half of the old dashboard; the rest went to the Today box on the wall.
 */
export default async function Floor() {
  const { supabase, profile: me } = await requireFighter();
  await expireChallenges(); // closes challenges nobody answered (also runs from cron)
  const t = await getT();
  const night = await loadDeeds(me);
  const show = (key: "blitz" | "callout") => panelOpen(key, night.deeds, night.marks);
  const weekAgo = new Date(Date.now() - BUSINESS_DAYS * 86_400_000).toISOString();

  const mineAll = (await fightsFor(supabase, me.id)).filter((f) => !(f.mode === "ghost" && f.opponent_id === me.id));
  const [locked, { data: liveData }, { data: walkData }] = await Promise.all([
    lockedInFightIds(supabase, mineAll, me.id),
    supabase
      .from("fights")
      .select("*")
      .eq("status", "active")
      .in("mode", ["live", "card"])
      .gt("last_action_at", new Date(Date.now() - 6 * 3_600_000).toISOString())
      .order("last_action_at", { ascending: false })
      .limit(40),
    supabase
      .from("fights")
      .select("*")
      .eq("status", "finished")
      .eq("end_reason", "forfeit")
      .in("mode", ["live", "card"])
      .gt("finished_at", weekAgo)
      .order("finished_at", { ascending: false })
      .limit(20),
  ]);

  const active = mineAll.filter((f) => f.status === "active");
  const yourMove = active.filter((f) => !locked.has(f.id));
  const theirMove = active.filter((f) => locked.has(f.id));
  const incoming = mineAll.filter((f) => f.status === "pending" && f.opponent_id === me.id);
  const outgoing = mineAll.filter((f) => f.status === "pending" && f.challenger_id === me.id);
  const recent = mineAll.filter((f) => f.status === "finished").slice(0, 8);
  const ringside = ringsideOrder(((liveData ?? []) as Fight[]).filter((f) => f.challenger_id !== me.id && f.opponent_id !== me.id));
  const walkouts = ((walkData ?? []) as Fight[]).filter(isWalkout);

  const business = await businessFor(walkouts.map((f) => f.id), me.id);
  const people = await profilesById(
    supabase,
    [
      ...[...mineAll, ...ringside, ...walkouts].flatMap((f) => [f.challenger_id, f.opponent_id]),
      ...[...business.values()].flatMap((b) => b.winners),
    ],
  );

  return (
    <div className="space-y-10">
      <DashboardLive userId={me.id} />
      <header>
        <h1 className="display-pop text-5xl sm:text-6xl">{t("floor.title")}</h1>
        <p className="mt-3 max-w-2xl font-medium text-muted">
          {t("floor.sub")}
        </p>
      </header>

      {show("blitz") || show("callout") ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
          {show("blitz") ? <BlitzFinder /> : null}
          {show("callout") ? (
            <section aria-labelledby="call-out" className="card-game relative z-20">
              <h2 id="call-out" className="game rounded-t-[13px] border-b-[3px] border-ink bg-p2 px-4 py-2.5 text-lg text-white">{t("callout.title")}</h2>
              <ActionForm action={challenge} className="space-y-3 p-4">
                <label htmlFor="handle" className="label">{t("callout.label")}</label>
                <FighterPicker id="handle" />
                <SubmitButton className="w-full" pending={t("callout.sending")}>{t("callout.send")}</SubmitButton>
                <Link href="/fighters" className="block text-center text-sm font-bold underline decoration-2 underline-offset-4 hover:text-p2">{t("callout.browse")}</Link>
              </ActionForm>
            </section>
          ) : null}
        </div>
      ) : null}

      <Section id="floor-yours" title={t("floor.yourMove")} count={yourMove.length} hot>
        {yourMove.length ? (
          <ul className="space-y-3">{yourMove.map((f) => <FightRow key={f.id} fight={f} viewerId={me.id} people={people} />)}</ul>
        ) : (
          <Empty>
            {rich(t("floor.yourMove.empty"), [
              (s) => <Link href="/fighters" className="btn-link text-ink">{s}</Link>,
              (s) => <Link href="/gym" className="btn-link text-ink">{s}</Link>,
            ])}
          </Empty>
        )}
      </Section>

      {incoming.length ? (
        <Section id="floor-called" title={t("floor.called")} count={incoming.length} hot>
          <ul className="space-y-3">
            {incoming.map((f) => {
              const from = people.get(f.challenger_id);
              return (
                <li key={f.id} className="card-game flex flex-wrap items-center gap-3 border-p2 p-3" style={{ background: "#ffe0e3" }}>
                  {from ? <FighterAvatar handle={from.handle} face={from.avatar_style} side="p2" size={48} /> : null}
                  <span className="min-w-0 flex-1">
                    <Link href={`/fighters/${from?.handle}`} className="game block truncate text-lg hover:text-p2">{name(from)}</Link>
                    <span className="text-sm font-medium">{t("floor.wantsFight")}</span>
                  </span>
                  <span className="flex gap-2">
                    <Link href={`/fights/${f.id}`} className="game rounded-md border-2 border-ink bg-volt px-3 py-1 text-base font-bold hover:bg-volt/80">
                      {t("button.reviewAccept")}
                    </Link>
                    <ActionForm action={decline}>
                      <input type="hidden" name="fight_id" value={f.id} />
                      <SubmitButton variant="quiet" pending="…">{t("floor.decline")}</SubmitButton>
                    </ActionForm>
                  </span>
                </li>
              );
            })}
          </ul>
        </Section>
      ) : null}

      {theirMove.length || outgoing.length ? (
        <Section id="floor-waiting" title={t("floor.waiting")} count={theirMove.length + outgoing.length}>
          <ul className="space-y-3">
            {theirMove.map((f) => <FightRow key={f.id} fight={f} viewerId={me.id} people={people} />)}
            {outgoing.map((f) => {
              const to = people.get(f.opponent_id);
              return (
                <li key={f.id} className="card-game flex flex-wrap items-center gap-3 p-3">
                  {to ? <FighterAvatar handle={to.handle} face={to.avatar_style} side="p2" size={40} /> : null}
                  <span className="min-w-0 flex-1 font-medium">
                    {rich(t("floor.waitingAccept", { name: name(to) }), [(s) => <span className="font-bold">{s}</span>])}
                  </span>
                  <ActionForm action={cancel}>
                    <input type="hidden" name="fight_id" value={f.id} />
                    <SubmitButton variant="quiet" pending="…" className="px-3 py-1.5 text-sm">{t("floor.withdraw")}</SubmitButton>
                  </ActionForm>
                </li>
              );
            })}
          </ul>
        </Section>
      ) : null}

      <Section id="floor-recent" title={t("floor.recent")} count={0}>
        {recent.length ? (
          <ul className="space-y-3">{recent.map((f) => <FightRow key={f.id} fight={f} viewerId={me.id} people={people} />)}</ul>
        ) : (
          <Empty>{rich(t("floor.recent.empty"), [(s) => <Link href="/gym" className="btn-link text-ink">{s}</Link>])}</Empty>
        )}
      </Section>

      <Section id="floor-ringside" title={t("floor.ringside")} count={ringside.length}>
        {ringside.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {ringside.map((f) => <RingsideCard key={f.id} fight={f} people={people} t={t} />)}
          </ul>
        ) : (
          <Empty>{t("floor.ringside.empty")}</Empty>
        )}
      </Section>

      <Section id="floor-walked" title={t("floor.business")} count={walkouts.length}>
        <p className="mb-3 max-w-2xl text-sm font-medium text-muted">
          {t("floor.business.sub", { n: CLOSER_DEFICIT })}
        </p>
        {walkouts.length ? (
          <ul className="space-y-3">
            {walkouts.map((f) => (
              <WalkoutCard key={f.id} fight={f} people={people} viewerId={me.id} run={business.get(f.id)!} t={t} />
            ))}
          </ul>
        ) : (
          <Empty>{t("floor.business.empty")}</Empty>
        )}
      </Section>
    </div>
  );
}

function WalkoutCard({
  fight: f,
  people,
  viewerId,
  run,
  t,
}: {
  t: T;
  fight: Fight;
  people: Map<string, Profile>;
  viewerId: string;
  run: { winners: string[]; mine: { practice_fight_id: string; finished_at: string | null; won: boolean | null } | null; tries: number };
}) {
  const walkerId = walkerOf(f) ?? "";
  const walker = people.get(walkerId);
  const winner = people.get(f.winner_id ?? "");
  const board = cornerBoard(boardOf(f), f.winner_id === f.challenger_id ? "b" : "a");
  const behind = deficitOf(board);
  const going = run.mine && run.mine.finished_at === null ? run.mine : null;
  return (
    <li className="card-game space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <FighterAvatar handle={walker?.handle ?? "?"} face={walker?.avatar_style} size={34} />
        <p className="min-w-0 flex-1 font-medium">
          {rich(
            t("floor.walked", {
              walker: name(walker),
              winner: name(winner),
              turn: f.current_round,
              state: behind > 0 ? t("floor.walked.down", { n: behind }) : behind < 0 ? t("floor.walked.ahead", { n: -behind }) : t("floor.walked.level"),
            }),
            [(s) => <span className="font-bold">{s}</span>, (s) => <span className="font-bold">{s}</span>],
          )}
        </p>
        <span className="text-xs font-bold text-muted">{f.finished_at ? ago(t.locale, f.finished_at) : ""}</span>
      </div>
      {run.winners.length ? (
        <p className="text-sm font-medium">
          {t("floor.finishedBy", { names: run.winners.map((id) => name(people.get(id))).join(", ") })}
        </p>
      ) : run.tries ? (
        <p className="text-sm font-medium text-muted">{run.tries === 1 ? t("floor.tries.one") : t("floor.tries.many", { n: run.tries })}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {going ? (
          <Link href={`/fights/${going.practice_fight_id}`} className="btn px-4 py-2 text-sm">{t("floor.backToIt")}</Link>
        ) : f.winner_id !== viewerId ? (
          <ActionForm action={finishIt}>
            <input type="hidden" name="fight_id" value={f.id} />
            <SubmitButton pending={t("floor.steppingIn")} className="px-4 py-2 text-sm">{walkerId === viewerId ? t("floor.finishOwn") : t("floor.finishIt")}</SubmitButton>
          </ActionForm>
        ) : (
          <span className="text-sm font-medium text-muted">{t("floor.youWon")}</span>
        )}
        <Link href={`/r/${f.id}`} className="btn-link text-sm text-ink">{t("floor.replay")}</Link>
      </div>
    </li>
  );
}

function RingsideCard({ fight: f, people, t }: { fight: Fight; people: Map<string, Profile>; t: T }) {
  const a = people.get(f.challenger_id);
  const b = people.get(f.opponent_id);
  return (
    <li>
      <Link href={`/fights/${f.id}`} className="card-game block space-y-2 p-3 hover:bg-volt-soft">
        <div className="flex items-center gap-2">
          <FighterAvatar handle={a?.handle ?? "?"} face={a?.avatar_style} size={30} side="p1" />
          <span className="min-w-0 flex-1 truncate font-bold">{name(a)}</span>
          <span className="game shrink-0 text-xs">{t("misc.vs")}</span>
          <span className="min-w-0 flex-1 truncate text-right font-bold">{name(b)}</span>
          <FighterAvatar handle={b?.handle ?? "?"} face={b?.avatar_style} size={30} side="p2" />
        </div>
        {f.a_hp !== null && f.a_max_hp && f.b_hp !== null && f.b_max_hp ? (
          <div className="grid grid-cols-2 gap-3">
            <HealthBar hp={f.a_hp} maxHp={f.a_max_hp} side="p1" label={t("floor.health", { name: name(a) })} />
            <HealthBar hp={f.b_hp} maxHp={f.b_max_hp} side="p2" label={t("floor.health", { name: name(b) })} />
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <span className="chip bg-volt text-xs">{t("floor.callIt", { n: f.current_round })}</span>
          {f.quick ? <span className="chip bg-p2 text-xs text-white">{t("floor.quick")}</span> : null}
          {f.mode === "card" ? <span className="chip text-xs">{t("floor.card")}</span> : null}
        </div>
      </Link>
    </li>
  );
}

function Section({ id, title, count, hot, children }: { id: string; title: string; count: number; hot?: boolean; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="panel">
        {title}
        {count ? <span className={`rounded-md px-1.5 text-sm ${hot ? "bg-p2 text-white" : "bg-line"}`}>{count}</span> : null}
      </h2>
      {children}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="card-game p-4 font-medium text-muted">{children}</p>;
}
