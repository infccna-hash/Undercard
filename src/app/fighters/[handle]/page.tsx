import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FightRow } from "@/components/fight-row";
import { BruiseMeter } from "@/components/health-bar";
import { FighterAvatar, RankBadge } from "@/components/game-ui";
import { challenge } from "@/app/actions/fights";
import { fightGhost, sparHouse } from "@/app/actions/daily";
import { ScarBadges } from "@/components/scar-badges";
import { ghostTells } from "@/lib/game/bots";
import { personalityOf } from "@/lib/game/personality";
import { getT } from "@/lib/i18n/server";
import type { Key } from "@/lib/i18n/dict";
import { ghostIsReady } from "@/lib/game/opponents";
import type { Scar } from "@/lib/types";
import { requireFighter } from "@/lib/auth";
import { healBruises, maxHpFor } from "@/lib/game/engine";
import { name } from "@/lib/format";
import { isHourOpen, orderRank } from "@/lib/cult";
import { OrderBadge, VowForm, VowQuote } from "@/components/cult-ui";
import { grudgeStatus, GRUDGE_AFTER } from "@/lib/game/grudges";
import { canMentor, isUnblooded, MENTOR_MIN_WINS } from "@/lib/game/mentors";
import { isOnline } from "@/lib/game/presence";
import { offerGrudgeAction, quickFight, vouchAction } from "@/app/actions/social";
import type { Mentorship } from "@/lib/types";
import { fightsFor, profilesById } from "@/lib/queries";
import { ProfileActions } from "@/components/profile-actions";
import { isRegular } from "@/lib/game/regulars";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Chapter, Profile } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const { handle } = await params;
  return { title: `@${handle}` };
}

export default async function FighterPage({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const { supabase, profile: me } = await requireFighter();
  const { data: fighter } = await supabase.from("profiles").select("*").eq("handle", handle).maybeSingle<Profile>();
  if (!fighter) notFound();
  // The Keeper isn't on any wall. Outside the Hour, there's nobody here.
  if (fighter.house_hidden && !isHourOpen()) notFound();

  const [allFights, chapterRes, rankRes, scarsRes, ghost] = await Promise.all([
    fightsFor(supabase, fighter.id, 40),
    supabase.from("chapter_members").select("role, chapters(*)").eq("user_id", fighter.id).maybeSingle(),
    supabase.from("profiles").select("id", { count: "exact", head: true }).gt("respect", fighter.respect).eq("is_house", false),
    supabase.from("scars").select("*").eq("user_id", fighter.id),
    fighter.is_house ? Promise.resolve(null) : ghostIsReady(fighter.id),
  ]);
  // The fight record shows fights this person actually fought.
  const fights = allFights.filter((f) => f.mode === "live" || f.mode === "card").slice(0, 20);
  const scars = (scarsRes.data ?? []) as Scar[];
  const tells = ghost?.ready ? ghostTells(ghost.model) : [];
  const persona = ghost ? personalityOf(ghost.model.overall) : null;
  const t = await getT();
  const people = await profilesById(supabase, fights.flatMap((f) => [f.challenger_id, f.opponent_id]));
  const chapter = (chapterRes.data?.chapters ?? null) as unknown as Chapter | null;
  const finished = fights.filter((f) => f.status === "finished");
  const isMe = fighter.id === me.id;
  const [regular, blockedRows] = isMe || fighter.is_house
    ? [false, []]
    : await Promise.all([
        isRegular(me.id, fighter.id),
        createAdminClient().from("blocks").select("blocker_id").in("blocker_id", [me.id, fighter.id]).in("blocked_id", [me.id, fighter.id]).then((r) => (r.data ?? []) as { blocker_id: string }[]),
      ]);
  const iBlocked = blockedRows.some((r) => r.blocker_id === me.id);
  const theyBlocked = blockedRows.some((r) => r.blocker_id === fighter.id);
  const bruises = healBruises(fighter.bruises, (Date.now() - new Date(fighter.bruises_at).getTime()) / 3_600_000);
  const total = fighter.wins + fighter.losses + fighter.draws;
  const [grudge, { data: mentorship }] = await Promise.all([
    !fighter.is_house && fighter.id !== me.id ? grudgeStatus(me.id, fighter.id) : Promise.resolve(null),
    supabase.from("mentorships").select("*").eq("mentee_id", fighter.id).in("status", ["offered", "active", "completed"]).maybeSingle<Mentorship>(),
  ]);
  const mentorPeople = mentorship ? await profilesById(supabase, [mentorship.mentor_id]) : new Map();
  const online = !fighter.is_house && isOnline(fighter);
  const standing = orderRank({
    fought: total > 0 || scars.length > 0 || allFights.some((f) => f.status === "finished"),
    scars: scars.length,
    wins: fighter.wins,
    legend: !!fighter.legend_at,
  });

  return (
    <div className="grid gap-12 lg:grid-cols-[1fr_18rem]">
      <div>
        <div className="flex flex-wrap items-center gap-5">
          <FighterAvatar handle={fighter.handle} face={fighter.avatar_style} size={104} scars={fighter.is_house ? undefined : scars.length} legend={!!fighter.legend_at} />
          <div className="min-w-0">
            <h1 className="display-pop break-words text-[clamp(2.75rem,9vw,5.5rem)]">{name(fighter)}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <RankBadge respect={fighter.respect} />
              {!fighter.is_house ? <OrderBadge title={standing.title} meaning={standing.meaning} legend={!!fighter.legend_at} /> : null}
            </div>
          </div>
        </div>
        {fighter.vow ? <VowQuote vow={fighter.vow} at={fighter.vow_at} /> : null}
        {isMe && !fighter.vow ? <VowForm /> : null}
        <p className="mt-3 text-muted">
          {online ? <span className="mr-2 inline-flex items-center gap-1 rounded-full border-2 border-ink bg-win px-2 py-0.5 text-xs font-bold text-white"><span className="size-1.5 rounded-full bg-white" />In the gym now</span> : null}
          @{fighter.handle}
          {chapter ? (
            <>
              , {chapterRes.data?.role === "leader" ? "leads" : "fights for"}{" "}
              <Link href={`/chapters/${chapter.slug}`} className="font-semibold text-ink hover:text-p2">{chapter.name}</Link>
            </>
          ) : null}
        </p>

        <dl className="card-game mt-8 grid grid-cols-2 gap-6 p-5 sm:grid-cols-4">
          {/* One fight rating up front; Blitz rating only once they've played Blitz (keep-or-cut: fold it into respect). */}
          <Stat
            label="Respect"
            value={fighter.respect}
            sub={fighter.is_house ? "House fighter" : `Ranked #${(rankRes.count ?? 0) + 1}${fighter.blitz_rating != null && fighter.blitz_rating !== 1000 ? `, Blitz ${fighter.blitz_rating}` : ""}`}
          />
          <Stat label="Record" value={`${fighter.wins}–${fighter.losses}–${fighter.draws}`} sub="Wins, losses, draws" />
          <Stat label="Win rate" value={total ? `${Math.round((fighter.wins / total) * 100)}%` : "–"} sub={`${total} fights`} />
          <div>
            <dt className="text-sm text-muted">Bruises</dt>
            <dd className="mt-2"><BruiseMeter bruises={bruises} /></dd>
            <dd className="mt-1 text-sm text-muted">{maxHpFor(bruises)} max health</dd>
            {/* Bruises and the stable are one system: a bruised fighter rests while another goes in. */}
            {fighter.id === me.id && bruises > 0 && total >= 3 ? (
              <dd className="mt-1 text-sm"><Link href="/stable" className="btn-link text-ink">Rest them: send another fighter in</Link></dd>
            ) : null}
          </div>
        </dl>

        {!fighter.is_house ? (
          <section className="mt-10" aria-labelledby="persona">
            <h2 id="persona" className="panel">{t("persona.title")}</h2>
            {persona ? (
              <div className="card-game grid gap-4 p-5 sm:grid-cols-[1fr_16rem]">
                <div className="min-w-0">
                  <p className="game text-2xl">
                    {t(`persona.${persona.archetype}.name` as Key)}
                    {persona.lean ? <span className="ms-2 text-base text-muted">{t("persona.lean", { x: t(`persona.${persona.lean}.name` as Key).toLowerCase() })}</span> : null}
                  </p>
                  <p className="mt-1 max-w-prose font-medium">{t(`persona.${persona.archetype}.text` as Key)}</p>
                  <p className="mt-2 text-xs font-medium text-muted">{t("persona.from", { n: persona.samples })}</p>
                </div>
                <div className="space-y-3">
                  <div>
                    <p className="text-xs font-bold">{t("persona.favs")}</p>
                    <ul className="mt-1 space-y-1">
                      {persona.favourites.map((f) => (
                        <li key={f.action} className="flex items-center gap-2 text-sm font-semibold">
                          <span className="w-20 shrink-0 truncate">{t(`act.${f.action}` as Key)}</span>
                          <span className="h-2.5 flex-1 overflow-hidden rounded-full border-2 border-ink bg-card">
                            <span className="block h-full bg-volt" style={{ width: `${Math.round(f.share * 100)}%` }} />
                          </span>
                          <span className="w-9 text-end text-xs tabular-nums">{Math.round(f.share * 100)}%</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="text-xs font-bold">{t("persona.aggression")}</p>
                    <div className="relative mt-1 h-3 rounded-full border-2 border-ink" style={{ background: "linear-gradient(90deg,#12a150,#ffd21f,#ff3341)" }} role="img" aria-label={`${Math.round(persona.aggression * 100)}% attacking actions`}>
                      <span className="absolute -top-1 h-4 w-1.5 -translate-x-1/2 rounded bg-ink" style={{ left: `${Math.round(persona.aggression * 100)}%` }} />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <p className="card-game p-4 font-medium text-muted">{t("persona.notYet")}</p>
            )}
          </section>
        ) : null}

        {fighter.is_house && fighter.house_tell ? (
          <section className="mt-10" aria-labelledby="tell">
            <h2 id="tell" className="panel">Scouting report</h2>
            <p className="card-game p-4 text-lg font-medium" style={{ background: "#fff4c2" }}>{fighter.house_tell}</p>
          </section>
        ) : null}

        {!fighter.is_house ? (
          <section className="mt-10" aria-labelledby="scars">
            <h2 id="scars" className="panel">Scars</h2>
            <ScarBadges scars={scars} showLocked={isMe} />
          </section>
        ) : null}

        <section className="mt-12" aria-labelledby="history">
          <h2 id="history" className="panel">Fight history</h2>
          {finished.length ? (
            <ul className="space-y-3">{finished.map((f) => <FightRow key={f.id} fight={f} viewerId={fighter.id} people={people} />)}</ul>
          ) : (
            <p className="mt-3 text-muted">No finished fights yet.</p>
          )}
        </section>
      </div>

      {!isMe ? (
        <aside className="space-y-8">
          {fighter.is_house ? (
            <section className="card-game p-4">
              <h2 className="game text-lg">Spar with {name(fighter)}</h2>
              <p className="mt-1 text-sm font-medium text-muted">House fighters answer straight away.</p>
              <ActionForm action={sparHouse} className="mt-4">
                <input type="hidden" name="handle" value={fighter.handle} />
                <SubmitButton className="w-full" pending="Stepping in…">Spar</SubmitButton>
              </ActionForm>
            </section>
          ) : (
            <>
              {iBlocked || theyBlocked ? (
                <section className="card-game p-4">
                  <h2 className="game text-lg">{iBlocked ? "You blocked them" : "Not available"}</h2>
                  <p className="mt-1 text-sm font-medium text-muted">{iBlocked ? "Unblock them below to fight again." : `${name(fighter)} isn't taking challenges from you.`}</p>
                </section>
              ) : (
              <section className="card-game p-4">
                <h2 className="game text-lg">Call {name(fighter)} out</h2>
                <p className="mt-1 text-sm font-medium text-muted">They&apos;ll see it on their fights page and can accept whenever they&apos;re ready.</p>
                <ActionForm action={challenge} className="mt-4 space-y-2">
                  <input type="hidden" name="handle" value={fighter.handle} />
                  <SubmitButton className="w-full" pending="Sending…">Send challenge</SubmitButton>
                </ActionForm>
                {online ? (
                  <ActionForm action={quickFight} className="mt-2">
                    <input type="hidden" name="handle" value={fighter.handle} />
                    <SubmitButton variant="quiet" className="w-full" pending="…">Blitz now (45 seconds a turn)</SubmitButton>
                  </ActionForm>
                ) : null}
              </section>
              )}
              <ProfileActions userId={fighter.id} displayName={name(fighter)} regular={regular} blocked={iBlocked} />

              {grudge ? (
                <section className="card-game p-4" style={grudge.open ? { background: "#ffe0e3" } : undefined}>
                  <h2 className="game text-lg">Grudge match</h2>
                  {grudge.open ? (
                    <p className="mt-1 text-sm font-medium">
                      {grudge.open.status === "offered"
                        ? grudge.open.a_id === me.id ? "Offer sent. Waiting on them." : "They offered. Answer it in your inbox."
                        : `Running: ${grudge.open.a_id === me.id ? grudge.open.a_wins : grudge.open.b_wins}–${grudge.open.a_id === me.id ? grudge.open.b_wins : grudge.open.a_wins} to you. First to two.`}
                    </p>
                  ) : grudge.eligible ? (
                    <>
                      <p className="mt-1 text-sm font-medium">You&apos;ve fought {grudge.fights} times. Settle it: best of three, and it goes in the Chronicle.</p>
                      <ActionForm action={offerGrudgeAction} className="mt-3">
                        <input type="hidden" name="them" value={fighter.id} />
                        <SubmitButton className="w-full" pending="…">Offer a grudge match</SubmitButton>
                      </ActionForm>
                    </>
                  ) : (
                    <p className="mt-1 text-sm font-medium text-muted">Unlocks after {GRUDGE_AFTER} real fights between you ({grudge.fights} so far).</p>
                  )}
                </section>
              ) : null}

              {mentorship ? (
                <p className="card-game p-4 text-sm font-medium">
                  {name(mentorPeople.get(mentorship.mentor_id))} {mentorship.status === "completed" ? "vouched for them, and they delivered." : mentorship.status === "active" ? "is vouching for them." : "has offered to vouch for them."}
                </p>
              ) : isUnblooded(fighter) ? (
                <section className="card-game p-4">
                  <h2 className="game text-lg">Vouch for them</h2>
                  <p className="mt-1 text-sm font-medium">
                    New here. If they win their first real fight with you behind them, you both earn a scar.
                  </p>
                  {canMentor(me) ? (
                    <ActionForm action={vouchAction} className="mt-3">
                      <input type="hidden" name="mentee" value={fighter.id} />
                      <SubmitButton variant="quiet" className="w-full" pending="…">Offer to vouch</SubmitButton>
                    </ActionForm>
                  ) : (
                    <p className="mt-2 text-xs font-bold text-muted">You need {MENTOR_MIN_WINS} real wins to vouch for anyone.</p>
                  )}
                </section>
              ) : null}

              <section className="card-game overflow-hidden">
                <div className="flex items-center gap-3 border-b-[3px] border-ink bg-paper p-4">
                  <span className="opacity-60"><FighterAvatar handle={fighter.handle} face={fighter.avatar_style} size={44} /></span>
                  <div>
                    <h2 className="game text-lg leading-tight">Their ghost</h2>
                    <p className="text-xs font-bold text-muted">
                      Record {fighter.ghost_wins}–{fighter.ghost_losses}
                    </p>
                  </div>
                </div>
                <div className="p-4">
                  {ghost?.ready ? (
                    <>
                      <p className="text-sm font-medium">Fight a copy of how they play, right now, while they&apos;re away.</p>
                      {tells.length ? (
                        <ul className="mt-3 space-y-1.5 text-sm font-medium">
                          {tells.map((t) => (
                            <li key={t} className="flex gap-2"><span aria-hidden className="game text-p2">!</span>{t}</li>
                          ))}
                        </ul>
                      ) : null}
                      <ActionForm action={fightGhost} className="mt-4">
                        <input type="hidden" name="handle" value={fighter.handle} />
                        <SubmitButton variant="quiet" className="w-full" pending="Summoning…">Fight their ghost</SubmitButton>
                      </ActionForm>
                    </>
                  ) : (
                    <p className="text-sm font-medium text-muted">Not enough fights yet to leave a ghost. It appears after a couple of fights.</p>
                  )}
                </div>
              </section>
            </>
          )}
        </aside>
      ) : (
        <aside>
          <section className="card-game p-4">
            <h2 className="game text-lg">Your ghost</h2>
            <p className="mt-1 text-sm font-medium text-muted">
              Record {fighter.ghost_wins}–{fighter.ghost_losses}. Others fight it while you&apos;re away, and it plays the way you do.
            </p>
            {tells.length ? (
              <ul className="mt-3 space-y-1.5 text-sm font-medium">
                {tells.map((t) => (
                  <li key={t} className="flex gap-2"><span aria-hidden className="game text-p2">!</span>{t}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm font-medium">Fight a few more rounds and your ghost will appear.</p>
            )}
          </section>
        </aside>
      )}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub: string }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="display mt-1 text-4xl tabular-nums">{value}</dd>
      <dd className="text-sm text-muted">{sub}</dd>
    </div>
  );
}
