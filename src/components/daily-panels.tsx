import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar } from "@/components/game-ui";
import { challenge } from "@/app/actions/fights";
import { fightGhost, markReportSeen, sparHouse } from "@/app/actions/daily";
import { offerGrudgeAction } from "@/app/actions/social";
import { GRUDGE_AFTER } from "@/lib/game/grudges";
import { SCARS_INFO } from "@/lib/scars-info";
import { SKILL_INFO, isSkill } from "@/lib/game/engine";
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

export function MorningReport({ report, reportPeople, me }: { report: ReportData; reportPeople: Map<string, Profile>; me: Profile }) {
  return (
<section aria-labelledby="report" className="card-game-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-[3px] border-ink bg-p1 px-5 py-2.5 text-white">
            <h2 id="report" className="game text-lg">While you were away</h2>
            <form action={markReportSeen}>
              <button className="rounded-lg border-2 border-ink bg-card px-3 py-0.5 text-sm font-bold text-ink hover:bg-volt">Got it</button>
            </form>
          </div>
          <ul className="grid gap-x-6 gap-y-3 p-5 sm:grid-cols-2">
            {report.ghostFights.length ? (
              <li className="sm:col-span-2">
                <p className="font-bold">
                  Your ghost fought {report.ghostFights.length} {report.ghostFights.length === 1 ? "time" : "times"}:{" "}
                  <span className="text-win">{report.ghost.w} won</span>, <span className="text-blood">{report.ghost.l} lost</span>
                  {report.ghost.respect ? <span className="text-muted"> ({signed(report.ghost.respect)} respect)</span> : null}
                </p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {report.ghostFights.slice(0, 6).map((f) => {
                    const who = reportPeople.get(f.challenger_id);
                    const won = f.winner_id === me.id;
                    return (
                      <li key={f.id}>
                        <Link href={`/fights/${f.id}`} className="chip py-1 hover:bg-volt-soft">
                          <span className={won ? "text-win" : "text-blood"}>{won ? "W" : f.winner_id ? "L" : "D"}</span>
                          vs {name(who)}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ) : null}
            {report.finished.length ? (
              <li className="font-bold">
                {report.finished.length} {report.finished.length === 1 ? "fight" : "fights"} finished:{" "}
                <span className="text-win">{report.finished.filter((f) => f.winner_id === me.id).length} won</span>
              </li>
            ) : null}
            {report.healed > 0 ? (
              <li className="font-bold">
                {report.healed} {report.healed === 1 ? "bruise" : "bruises"} healed
              </li>
            ) : null}
            {report.circulating ? (
              <li className="font-bold text-p2">
                Someone is passing your file around ({report.circulating} {report.circulating === 1 ? "time" : "times"}). Time to change your style?
              </li>
            ) : null}
            {report.talk ? (
              <li className="font-bold">
                People are talking about you: {report.talk} new {report.talk === 1 ? "rumour" : "rumours"}.
              </li>
            ) : null}
            {report.pendingOffers ? (
              <li className="font-bold">
                <Link href="/intel" className="btn-link">
                  {report.pendingOffers} {report.pendingOffers === 1 ? "deal is" : "deals are"} waiting for your answer
                </Link>
              </li>
            ) : null}
            {report.newSkills.filter(isSkill).map((sk) => (
              <li key={sk} className="font-bold">
                New skill: <span className="text-bruise">{SKILL_INFO[sk].label}</span>.{" "}
                <Link href="/loadout" className="btn-link">Equip it</Link>
              </li>
            ))}
            {report.scars.map((sc) => (
              <li key={sc.kind} className="font-bold">
                New scar: <span className="text-p2">{SCARS_INFO[sc.kind].title}</span>
              </li>
            ))}
          </ul>
        </section>
  );
}

export function TonightCard({ night }: { night: NightData }) {
  return (
<section aria-labelledby="tonight" className="card-game-lg grid items-center gap-5 overflow-hidden p-5 sm:grid-cols-[auto_1fr_auto] sm:p-6" style={{ background: "#fff4c2" }}>
          <div className="relative w-fit">
            <span className={night.mode === "ghost" ? "block opacity-60" : "block"}>
              <FighterAvatar handle={night.opponent.handle} face={night.opponent.avatar_style} size={88} side="p2" />
            </span>
            <span className="game absolute -right-3 -top-3 rotate-12 rounded-md border-2 border-ink bg-p2 px-1.5 text-xs text-white">
              {night.mode === "ghost" ? "Ghost" : "House"}
            </span>
          </div>
          <div className="min-w-0">
            <h2 id="tonight" className="game text-sm text-muted">Tonight&apos;s card</h2>
            <p className="game mt-1 text-3xl leading-tight">
              {night.mode === "ghost" ? `${name(night.opponent)}'s ghost` : name(night.opponent)}
            </p>
            <p className="mt-1 font-medium">{night.why}</p>
            {night.mode === "house" && night.opponent.house_tell ? (
              <p className="mt-1 text-sm font-medium text-muted">{night.opponent.house_tell}</p>
            ) : null}
          </div>
          <div>
            {night.done ? (
              <p className="game rounded-xl border-[3px] border-ink bg-card px-4 py-3 text-center" style={{ boxShadow: "3px 3px 0 #000" }}>
                {night.done.won ? "Won tonight" : "Fought tonight"}
                <span className="mt-1 block text-xs font-bold text-muted">New card tomorrow</span>
              </p>
            ) : (
              <ActionForm action={night.mode === "ghost" ? fightGhost : sparHouse}>
                <input type="hidden" name="handle" value={night.opponent.handle} />
                <SubmitButton className="px-6 py-3.5 text-lg" pending="Stepping in…">Fight now</SubmitButton>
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
export function RivalCard({ rival, me, grudge = null }: { rival: RivalData; me: Profile; grudge?: RivalGrudge | null }) {
  return (
<section aria-labelledby="rival">
              <h2 id="rival" className="panel">Your rival</h2>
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
                      {rival.record.d ? `${rival.record.d} drawn, ` : ""}head to head
                    </p>
                  </div>
                  <FighterAvatar handle={rival.rival.handle} face={rival.rival.avatar_style} size={48} side="p2" />
                </div>
                <div className="border-t-[3px] border-ink bg-paper px-4 py-3">
                  <Link href={`/fighters/${rival.rival.handle}`} className="game block truncate text-lg hover:text-p2">
                    {name(rival.rival)}
                  </Link>
                  <p className="text-xs font-medium text-muted">
                    {rival.met ? `You've met ${rival.met} ${rival.met === 1 ? "time" : "times"} this month` : "Closest to you in respect"}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <ActionForm action={challenge}>
                      <input type="hidden" name="handle" value={rival.rival.handle} />
                      <SubmitButton className="px-3 py-1.5 text-sm" pending="…">Call out</SubmitButton>
                    </ActionForm>
                    {rival.ghostReady ? (
                      <ActionForm action={fightGhost}>
                        <input type="hidden" name="handle" value={rival.rival.handle} />
                        <SubmitButton variant="quiet" className="px-3 py-1.5 text-sm" pending="…">Fight ghost</SubmitButton>
                      </ActionForm>
                    ) : null}
                  </div>
                  {grudge && grudge.fights > 0 ? (
                    <div className="mt-3 border-t-2 border-dashed border-ink/30 pt-3 text-sm font-medium">
                      {grudge.open ? (
                        <p>
                          <span className="font-bold">Grudge match: </span>
                          {grudge.open.status === "offered"
                            ? grudge.open.a_id === me.id ? "offer sent, waiting on them." : "they offered. Answer it in your inbox."
                            : `${grudge.open.a_id === me.id ? grudge.open.a_wins : grudge.open.b_wins}–${grudge.open.a_id === me.id ? grudge.open.b_wins : grudge.open.a_wins} to you, first to two.`}
                        </p>
                      ) : grudge.eligible ? (
                        <ActionForm action={offerGrudgeAction} className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="them" value={rival.rival.id} />
                          <span className="min-w-0 flex-1">Settle it: best of three, and it goes in the Chronicle.</span>
                          <SubmitButton className="px-3 py-1.5 text-sm" pending="…">Offer a grudge match</SubmitButton>
                        </ActionForm>
                      ) : (
                        <p className="text-muted">Grudge match after {GRUDGE_AFTER} real fights between you ({grudge.fights} so far).</p>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            </section>
  );
}
