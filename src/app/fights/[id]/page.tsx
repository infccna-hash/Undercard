import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FightLive } from "@/components/fight-live";
import { MoveToken } from "@/components/game-ui";
import { Hud, LastExchange, Result } from "@/components/fight-hud";
import { MoveCard } from "@/components/move-card";
import { MoveChart } from "@/components/move-chart";
import { MovePicker } from "@/components/move-picker";
import { accept, cancel, decline, forfeit } from "@/app/actions/fights";
import { towel } from "@/app/actions/daily";
import { ghostTells } from "@/lib/game/bots";
import { loadGhostModel } from "@/lib/game/opponents";
import { myFiles, receivedFiles } from "@/lib/game/intel";
import { rumourText, visibleRumours } from "@/lib/game/rumours";
import { QualityPips, Tells, VerdictChip, VerifiedStamp } from "@/components/street-ui";
import { requireFighter } from "@/lib/auth";
import { MOVE_INFO, RULES, type Move } from "@/lib/game/engine";
import { name, timeAgo } from "@/lib/format";
import { profilesById } from "@/lib/queries";
import type { Fight, FightRound } from "@/lib/types";

export const metadata: Metadata = { title: "Fight" };

export default async function FightPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, profile: me } = await requireFighter();

  const { data: fight } = await supabase.from("fights").select("*").eq("id", id).maybeSingle<Fight>();
  if (!fight) notFound();

  const [people, roundsRes, myMoveRes] = await Promise.all([
    profilesById(supabase, [fight.challenger_id, fight.opponent_id]),
    supabase.from("fight_rounds").select("*").eq("fight_id", id).order("round", { ascending: false }),
    supabase
      .from("fight_moves")
      .select("move")
      .eq("fight_id", id)
      .eq("round", fight.current_round)
      .eq("fighter_id", me.id)
      .maybeSingle(),
  ]);
  const rounds = (roundsRes.data as FightRound[] | null) ?? [];
  const a = people.get(fight.challenger_id)!;
  const b = people.get(fight.opponent_id)!;
  const mySide = fight.challenger_id === me.id ? "a" : fight.opponent_id === me.id ? "b" : null;
  const opponent = mySide === "a" ? b : mySide === "b" ? a : null;
  const myLockedMove = fight.status === "active" ? (myMoveRes.data?.move as Move | undefined) : undefined;
  const forfeitAt = new Date(new Date(fight.last_action_at).getTime() + RULES.forfeitHours * 3_600_000);
  const practice = fight.mode === "house" || fight.mode === "ghost";
  const tells = fight.mode === "ghost" ? ghostTells(await loadGhostModel(b.id)) : fight.mode === "house" && b.house_tell ? [b.house_tell] : [];
  // Intel on the person across from you: your own file, files passed to you, and rumours.
  const intelTarget = opponent && !opponent.is_house ? opponent : null;
  const [ownFile, givenFiles, talk] = intelTarget
    ? await Promise.all([myFiles(me.id, intelTarget.id), receivedFiles(me.id, intelTarget.id), visibleRumours(me.id, intelTarget.id)])
    : [[], [], []];
  const givenFresh = givenFiles.filter((f) => f.fresh).slice(0, 2);
  const givers = await profilesById(supabase, [...givenFresh.map((f) => f.fromId), ...talk.map((r) => r.author_id)]);
  const modeLabel = {
    live: "Live fight",
    card: "Weekly fight card",
    house: "Sparring in The Basement",
    ghost: `Ghost fight`,
  }[fight.mode];

  return (
    <div className="space-y-6">
      <FightLive fightId={fight.id} />
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/dashboard" className="chip hover:bg-volt-soft">
          <span aria-hidden>←</span> Your fights
        </Link>
        <span className="chip bg-ink text-paper">{modeLabel}</span>
        {practice && !fight.rated ? <span className="chip bg-volt-soft">Unrated: you already had a rated one today</span> : null}
      </div>

      <Hud fight={fight} a={a} b={b} mySide={mySide} latest={rounds[0]} />

      {rounds[0] && fight.status !== "pending" ? <LastExchange round={rounds[0]} a={a} b={b} /> : null}

      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-8">
          {fight.status === "pending" ? (
            <section className="card-game-lg p-6">
              {mySide === "b" ? (
                <>
                  <p className="game text-2xl">{name(a)} is calling you out</p>
                  <p className="mt-2 text-muted">
                    Accept and you both start with full stamina. Health starts lower for anyone carrying bruises.
                  </p>
                  <div className="mt-5 flex flex-wrap gap-3">
                    <ActionForm action={accept}>
                      <input type="hidden" name="fight_id" value={fight.id} />
                      <SubmitButton pending="Stepping in…" className="py-3 text-lg">Accept fight</SubmitButton>
                    </ActionForm>
                    <ActionForm action={decline}>
                      <input type="hidden" name="fight_id" value={fight.id} />
                      <SubmitButton variant="quiet" pending="…" className="py-3">Decline</SubmitButton>
                    </ActionForm>
                  </div>
                </>
              ) : mySide === "a" ? (
                <>
                  <p className="game text-2xl">Waiting for {name(b)}</p>
                  <p className="mt-2 text-muted">Challenge sent {timeAgo(fight.created_at)}. The fight starts when they accept.</p>
                  <ActionForm action={cancel} className="mt-5">
                    <input type="hidden" name="fight_id" value={fight.id} />
                    <SubmitButton variant="quiet" pending="…">Withdraw challenge</SubmitButton>
                  </ActionForm>
                </>
              ) : (
                <p className="text-muted">This challenge hasn&apos;t been accepted yet.</p>
              )}
            </section>
          ) : null}

          {fight.status === "active" && practice && mySide === "b" ? (
            <section className="card-game-lg p-6">
              <p className="game text-2xl">Your ghost is fighting this one</p>
              <p className="mt-2 text-muted">It plays the way you do. You&apos;ll see the result in your morning report.</p>
            </section>
          ) : fight.status === "active" && mySide ? (
            myLockedMove ? (
              <section className="card-game-lg flex flex-wrap items-center gap-6 p-6">
                <div className="relative w-36 shrink-0 -rotate-3">
                  <MoveCard move={myLockedMove} selected compact />
                  <span className="game absolute -right-3 top-8 rotate-12 rounded-lg border-[3px] border-ink bg-p2 px-2 py-1 text-sm text-white" style={{ boxShadow: "3px 3px 0 #000" }}>
                    Locked in
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="game text-2xl">Waiting for {name(opponent)}</p>
                  <p className="mt-2 text-muted">
                    You locked in {MOVE_INFO[myLockedMove].label.toLowerCase()}. This screen updates the moment they pick.
                  </p>
                  {forfeitAt.getTime() <= Date.now() ? (
                    <ActionForm action={forfeit} className="mt-4">
                      <input type="hidden" name="fight_id" value={fight.id} />
                      <p className="mb-3 text-sm font-bold">They&apos;ve been silent for over {RULES.forfeitHours} hours.</p>
                      <SubmitButton pending="Claiming…">Claim win by forfeit</SubmitButton>
                    </ActionForm>
                  ) : (
                    <p className="mt-3 text-sm font-medium text-muted">
                      No answer within {RULES.forfeitHours} hours and you can claim the win.
                    </p>
                  )}
                </div>
              </section>
            ) : (
              <MovePicker
                fightId={fight.id}
                round={fight.current_round}
                stamina={(mySide === "a" ? fight.a_stamina : fight.b_stamina) ?? 0}
                skills={mySide === "a" ? fight.a_skills : fight.b_skills}
              />
            )
          ) : null}

          {fight.status === "active" && practice && mySide === "a" ? (
            <ActionForm action={towel}>
              <input type="hidden" name="fight_id" value={fight.id} />
              <button className="text-sm font-bold text-muted underline decoration-2 underline-offset-4 hover:text-p2">
                Throw in the towel (counts as a loss)
              </button>
            </ActionForm>
          ) : null}

          {fight.status === "finished" ? <Result fight={fight} a={a} b={b} viewerId={me.id} /> : null}
          {fight.status === "declined" ? <p className="card-game p-5 text-lg font-bold">{name(b)} declined the fight.</p> : null}
          {fight.status === "cancelled" ? <p className="card-game p-5 text-lg font-bold">{name(a)} withdrew the challenge.</p> : null}
        </div>

        <aside className="space-y-8">
          {tells.length ? (
            <section aria-labelledby="tells">
              <h2 id="tells" className="panel">{fight.mode === "ghost" ? "Their habits" : "Scouting report"}</h2>
              <ul className="card-game space-y-2 p-4 text-sm font-medium" style={{ background: "#fff4c2" }}>
                {tells.map((t) => (
                  <li key={t} className="flex gap-2">
                    <span aria-hidden className="game text-p2">!</span>
                    {t}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {intelTarget && (ownFile.length || givenFresh.length || talk.length) ? (
            <section aria-labelledby="intel">
              <h2 id="intel" className="panel">Intel on {name(intelTarget)}</h2>
              <div className="space-y-3">
                {ownFile[0] ? (
                  <div className="card-game space-y-2 p-4">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-muted">What you&apos;ve seen ({ownFile[0].fights} {ownFile[0].fights === 1 ? "fight" : "fights"})</p>
                      <QualityPips quality={ownFile[0].quality} samples={ownFile[0].samples} />
                    </div>
                    <Tells tells={ownFile[0].tells} />
                  </div>
                ) : null}
                {givenFresh.map((f) => (
                  <div key={f.id} className="card-game space-y-2 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-muted">From {name(givers.get(f.fromId))}</p>
                      <VerifiedStamp />
                    </div>
                    <Tells tells={f.tells} />
                  </div>
                ))}
                {talk.slice(0, 3).map((r) => (
                  <div key={r.id} className="card-game space-y-1.5 p-4">
                    <p className="text-xs font-bold text-muted">{r.author_id === me.id ? "Your rumour" : `${name(givers.get(r.author_id))} says`}</p>
                    <p className="font-bold">&ldquo;{rumourText(r, name(intelTarget))}&rdquo;</p>
                    <VerdictChip verdict={r.verdict} createdAt={r.created_at} />
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {rounds.length ? (
            <section aria-labelledby="log">
              <h2 id="log" className="panel">Combat feed</h2>
              <ol className="card-game divide-y-2 divide-ink/10 overflow-hidden">
                {rounds.map((r) => (
                  <li key={r.round} className="flex items-center gap-3 px-3 py-2.5">
                    <span className="game w-7 text-center text-lg text-muted">{r.round}</span>
                    <MoveToken move={r.move_a} size={30} />
                    <span className={`game w-12 text-center text-xs ${r.exchange === "a" ? "text-p1" : r.exchange === "b" ? "text-p2" : "text-muted"}`}>
                      {r.exchange === "a" ? "◀ hit" : r.exchange === "b" ? "hit ▶" : r.exchange === "trade" ? "trade" : "even"}
                    </span>
                    <MoveToken move={r.move_b} size={30} />
                    <span className="ml-auto text-right text-xs font-bold tabular-nums">
                      {r.damage_to_a ? <span className="block text-p1">−{r.damage_to_a}</span> : null}
                      {r.damage_to_b ? <span className="block text-p2">−{r.damage_to_b}</span> : null}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          <section aria-labelledby="matchups">
            <h2 id="matchups" className="panel">Matchups</h2>
            <MoveChart compact />
            <p className="mt-3 text-sm text-muted">
              Stamina refills {RULES.staminaRegen} a round. A card you can&apos;t afford becomes a stumble, which loses to
              everything. After {RULES.maxRounds} rounds the judges decide on health left.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
