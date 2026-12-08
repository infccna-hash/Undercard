import { getT, houseTell } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";
import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar } from "@/components/game-ui";
import { challenge } from "@/app/actions/fights";
import { fightGhost, markReportSeen, sparHouse } from "@/app/actions/daily";
import { offerGrudgeAction } from "@/app/actions/social";
import { GRUDGE_AFTER } from "@/lib/game/grudges";
import { SCARS_INFO } from "@/lib/scars-info";
import { isSkill } from "@/lib/game/engine";
import { name, signed } from "@/lib/format";
import type { Fight, Grudge, Profile, Scar } from "@/lib/types";

/** What grudgeStatus() says about you and your rival. */
export interface RivalGrudge { fights: number; open: Grudge | null; eligible: boolean }

/* The three daily-loop panels on the dashboard. Data comes from lib/daily.ts. */

export interface ReportData {
  ghostFights: Fight[];
  ghost: { w: number; l: number; respect: number };
  finished: Fight[];
  scars: Scar[];
  healed: number;
  circulating: number;
  talk: number;
  pendingOffers: number;
  newSkills: string[];
  empty: boolean;
}
export interface NightData {
  opponent: Profile;
  mode: "ghost" | "house";
  why: string;
  done: { won: boolean } | null;
}
export interface RivalData {
  rival: Profile;
  record: { w: number; l: number; d: number };
  met: number;
  ghostReady: boolean;
}

export async function MorningReport({ report, reportPeople, me }: { report: ReportData; reportPeople: Map<string, Profile>; me: Profile }) {
  const t = await getT();
  return (
<section aria-labelledby="report" className="card-game-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-[3px] border-ink bg-p1 px-5 py-2.5 text-white">
            <h2 id="report" className="game text-lg">{t("day.away")}</h2>
            <form action={markReportSeen}>
              <button className="rounded-lg border-2 border-ink bg-card px-3 py-0.5 text-sm font-bold text-ink hover:bg-volt">{t("day.gotIt")}</button>
            </form>
          </div>
          <ul className="grid gap-x-6 gap-y-3 p-5 sm:grid-cols-2">
            {report.ghostFights.length ? (
              <li className="sm:col-span-2">
                <p className="font-bold">
                  {rich(
                    report.ghostFights.length === 1
                      ? t("day.ghost.one", { w: report.ghost.w, l: report.ghost.l })
                      : t("day.ghost", { n: report.ghostFights.length, w: report.ghost.w, l: report.ghost.l }),
                    [(s) => <span className="text-win">{s}</span>, (s) => <span className="text-blood">{s}</span>],
                  )}
                  {report.ghost.respect ? <span className="text-muted">{t("day.ghostRespect", { d: signed(report.ghost.respect) })}</span> : null}
                </p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {report.ghostFights.slice(0, 6).map((f) => {
                    const who = reportPeople.get(f.challenger_id);
                    const won = f.winner_id === me.id;
                    return (
                      <li key={f.id}>
                        <Link href={`/fights/${f.id}`} className="chip py-1 hover:bg-volt-soft">
                          <span className={won ? "text-win" : "text-blood"}>{won ? t("day.W") : f.winner_id ? t("day.L") : t("day.D")}</span>
                          {t("day.vs", { name: name(who) })}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ) : null}
            {report.finished.length ? (
              <li className="font-bold">
                {rich(
                  report.finished.length === 1
                    ? t("day.finished.one", { w: report.finished.filter((f) => f.winner_id === me.id).length })
                    : t("day.finished", { n: report.finished.length, w: report.finished.filter((f) => f.winner_id === me.id).length }),
                  [(s) => <span className="text-win">{s}</span>],
                )}
              </li>
            ) : null}
            {report.healed > 0 ? (
              <li className="font-bold">
                {report.healed === 1 ? t("day.healed.one") : t("day.healed", { n: report.healed })}
              </li>
            ) : null}
            {report.circulating ? (
              <li className="font-bold text-p2">
                {report.circulating === 1 ? t("day.file.one") : t("day.file", { n: report.circulating })}
              </li>
            ) : null}
            {report.talk ? (
              <li className="font-bold">
                {report.talk === 1 ? t("day.talk.one") : t("day.talk", { n: report.talk })}
              </li>
            ) : null}
            {report.pendingOffers ? (
              <li className="font-bold">
                <Link href="/intel" className="btn-link">
                  {report.pendingOffers === 1 ? t("day.deals.one") : t("day.deals", { n: report.pendingOffers })}
                </Link>
              </li>
            ) : null}
            {report.newSkills.filter(isSkill).map((sk) => (
              <li key={sk} className="font-bold">
                {rich(t("day.newSkill", { skill: t(`skill.${sk}`) }), [(s) => <span className="text-bruise">{s}</span>])}{" "}
                <Link href="/loadout" className="btn-link">{t("day.equip")}</Link>
              </li>
            ))}
            {report.scars.map((sc) => (
              <li key={sc.kind} className="font-bold">
                {rich(t("day.newScar", { scar: SCARS_INFO[sc.kind].title }), [(s) => <span className="text-p2">{s}</span>])}
              </li>
            ))}
          </ul>
        </section>
  );
}

export async function TonightCard({ night }: { night: NightData }) {
  const t = await getT();
  return (
<section aria-labelledby="tonight" className="card-game-lg grid items-center gap-5 overflow-hidden p-5 sm:grid-cols-[auto_1fr_auto] sm:p-6" style={{ background: "#fff4c2" }}>
          <div className="relative w-fit">
            <span className={night.mode === "ghost" ? "block opacity-60" : "block"}>
              <FighterAvatar handle={night.opponent.handle} face={night.opponent.avatar_style} size={88} side="p2" />
            </span>
            <span className="game absolute -right-3 -top-3 rotate-12 rounded-md border-2 border-ink bg-p2 px-1.5 text-xs text-white">
              {night.mode === "ghost" ? t("day.ghostTag") : t("day.houseTag")}
            </span>
          </div>
          <div className="min-w-0">
            <h2 id="tonight" className="game text-sm text-muted">{t("day.tonight")}</h2>
            <p className="game mt-1 text-3xl leading-tight">
              {night.mode === "ghost" ? t("day.ghostOf", { name: name(night.opponent) }) : name(night.opponent)}
            </p>
            <p className="mt-1 font-medium">{night.why}</p>
            {night.mode === "house" && night.opponent.house_tell ? (
              <p className="mt-1 text-sm font-medium text-muted">{houseTell(t, night.opponent.handle, night.opponent.house_tell)}</p>
            ) : null}
          </div>
          <div>
            {night.done ? (
              <p className="game rounded-xl border-[3px] border-ink bg-card px-4 py-3 text-center" style={{ boxShadow: "3px 3px 0 #000" }}>
                {night.done.won ? t("day.wonTonight") : t("day.foughtTonight")}
                <span className="mt-1 block text-xs font-bold text-muted">{t("day.tomorrow")}</span>
              </p>
            ) : (
              <ActionForm action={night.mode === "ghost" ? fightGhost : sparHouse}>
                <input type="hidden" name="handle" value={night.opponent.handle} />
                <SubmitButton className="px-6 py-3.5 text-lg" pending={t("day.steppingIn")}>{t("day.fightNow")}</SubmitButton>
              </ActionForm>
            )}
          </div>
        </section>
  );
}

/**
 * Your rival, and the grudge match with them (keep-or-cut: rival and grudges
 * are one rivalry feature). The grudge part shows once you've met at all.
 */
export async function RivalCard({ rival, me, grudge = null }: { rival: RivalData; me: Profile; grudge?: RivalGrudge | null }) {
  const t = await getT();
  return (
<section aria-labelledby="rival">
              <h2 id="rival" className="panel">{t("day.rival")}</h2>
              <div className="card-game overflow-hidden">
                <div className="flex items-center justify-between gap-2 p-4">
                  <FighterAvatar handle={me.handle} face={me.avatar_style} size={48} side="p1" />
                  <div className="text-center">
                    <p className="game text-3xl leading-none tabular-nums">
                      <span className="text-p1">{rival.record.w}</span>
                      <span className="mx-1 text-muted">–</span>
                      <span className="text-p2">{rival.record.l}</span>
                    </p>
                    <p className="mt-1 text-[0.65rem] font-bold text-muted">
                      {rival.record.d ? t("day.h2hDrawn", { n: rival.record.d }) : t("day.h2h")}
                    </p>
                  </div>
                  <FighterAvatar handle={rival.rival.handle} face={rival.rival.avatar_style} size={48} side="p2" />
                </div>
                <div className="border-t-[3px] border-ink bg-paper px-4 py-3">
                  <Link href={`/fighters/${rival.rival.handle}`} className="game block truncate text-lg hover:text-p2">
                    {name(rival.rival)}
                  </Link>
                  <p className="text-xs font-medium text-muted">
                    {rival.met ? (rival.met === 1 ? t("day.met.one") : t("day.met", { n: rival.met })) : t("day.closest")}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <ActionForm action={challenge}>
                      <input type="hidden" name="handle" value={rival.rival.handle} />
                      <SubmitButton className="px-3 py-1.5 text-sm" pending="…">{t("day.callOut")}</SubmitButton>
                    </ActionForm>
                    {rival.ghostReady ? (
                      <ActionForm action={fightGhost}>
                        <input type="hidden" name="handle" value={rival.rival.handle} />
                        <SubmitButton variant="quiet" className="px-3 py-1.5 text-sm" pending="…">{t("day.fightGhost")}</SubmitButton>
                      </ActionForm>
                    ) : null}
                  </div>
                  {grudge && grudge.fights > 0 ? (
                    <div className="mt-3 border-t-2 border-dashed border-ink/30 pt-3 text-sm font-medium">
                      {grudge.open ? (
                        <p>
                          <span className="font-bold">{t("day.grudge")} </span>
                          {grudge.open.status === "offered"
                            ? grudge.open.a_id === me.id ? t("day.grudgeSent") : t("day.grudgeOffered")
                            : t("day.grudgeRunning", {
                                me: grudge.open.a_id === me.id ? grudge.open.a_wins : grudge.open.b_wins,
                                them: grudge.open.a_id === me.id ? grudge.open.b_wins : grudge.open.a_wins,
                              })}
                        </p>
                      ) : grudge.eligible ? (
                        <ActionForm action={offerGrudgeAction} className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="them" value={rival.rival.id} />
                          <span className="min-w-0 flex-1">{t("day.grudgeSettle")}</span>
                          <SubmitButton className="px-3 py-1.5 text-sm" pending="…">{t("day.grudgeOffer")}</SubmitButton>
                        </ActionForm>
                      ) : (
                        <p className="text-muted">{t("day.grudgeLocked", { need: GRUDGE_AFTER, n: grudge.fights })}</p>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            </section>
  );
}
