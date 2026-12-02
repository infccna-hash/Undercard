import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FightLive } from "@/components/fight-live";
import { MOVE_COLOR, MoveIcon, MoveToken } from "@/components/game-ui";
import { Result } from "@/components/fight-hud";
import { MoveChart } from "@/components/move-chart";
import { Arena, type ArenaBeat } from "@/components/arena/arena";
import { ComboBuilder } from "@/components/arena/combo-builder";
import { accept, cancel, decline, forfeit } from "@/app/actions/fights";
import { towel } from "@/app/actions/daily";
import { ghostTells } from "@/lib/game/bots";
import { loadGhostModel } from "@/lib/game/opponents";
import { myFiles, receivedFiles } from "@/lib/game/intel";
import { rumourText, visibleRumours } from "@/lib/game/rumours";
import { QualityPips, Tells, VerdictChip, VerifiedStamp } from "@/components/street-ui";
import { requireFighter } from "@/lib/auth";
import { MOVE_INFO, NAMED_COMBOS, RULES, WEEKLY_RULES, isRuleKey, type Move, type NamedCombo } from "@/lib/game/engine";
import { forfeitAvailableAt } from "@/lib/game/fight-service";
import { TAUNTS } from "@/lib/game/taunts";
import { predictTurn, taunt } from "@/app/actions/social";
import { ShareFight, TurnClock } from "@/components/social-ui";
import type { Grudge } from "@/lib/types";
import { name, timeAgo } from "@/lib/format";
import { profilesById } from "@/lib/queries";
import { isLorePage } from "@/lib/cult";
import { PagesFound } from "@/components/cult-ui";
import type { Fight, FightRound } from "@/lib/types";

export const metadata: Metadata = { title: "Fight" };

export default async function FightPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, profile: me } = await requireFighter();

  const { data: fight } = await supabase.from("fights").select("*").eq("id", id).maybeSingle<Fight>();
  if (!fight) notFound();

  const [people, roundsRes, myMoveRes, discRes] = await Promise.all([
    profilesById(supabase, [fight.challenger_id, fight.opponent_id]),
    supabase.from("fight_rounds").select("*").eq("fight_id", id).order("round", { ascending: false }),
    supabase
      .from("fight_moves")
      .select("move, beats")
      .eq("fight_id", id)
      .eq("round", fight.current_round)
      .eq("fighter_id", me.id)
      .maybeSingle(),
    supabase.from("combo_discoveries").select("combo"), // RLS: only your own
  ]);
  const { data: pagesHere } = fight.status === "finished"
    ? await supabase.from("lore_unlocks").select("page").eq("fight_id", id).eq("user_id", me.id) // RLS: only your own
    : { data: null };
  const foundHere = ((pagesHere ?? []) as { page: string }[]).map((r) => r.page).filter(isLorePage);
  const discovered = ((discRes.data ?? []) as { combo: string }[]).map((d) => d.combo);
  const rounds = (roundsRes.data as FightRound[] | null) ?? [];
  const a = people.get(fight.challenger_id)!;
  const b = people.get(fight.opponent_id)!;
  const mySide = fight.challenger_id === me.id ? "a" : fight.opponent_id === me.id ? "b" : null;
  const opponent = mySide === "a" ? b : mySide === "b" ? a : null;
  const lockedRow = fight.status === "active" ? myMoveRes.data : null;
  const myLockedCombo = lockedRow
    ? (((lockedRow.beats as string[] | null) ?? [lockedRow.move, lockedRow.move, lockedRow.move]) as Move[])
    : undefined;

  // The latest turn, for the arena replay, and the state just before it.
  const ordered = [...rounds].sort((x, y) => x.round - y.round);
  const lastTurn = ordered.at(-1)?.turn ?? ordered.at(-1)?.round ?? 0;
  const turnBeats = ordered.filter((r) => (r.turn ?? r.round) === lastTurn);
  const prev = ordered.filter((r) => (r.turn ?? r.round) < lastTurn).at(-1);
  const before = turnBeats.length
    ? {
        aHp: prev?.a_hp ?? fight.a_max_hp ?? 100,
        bHp: prev?.b_hp ?? fight.b_max_hp ?? 100,
        aStamina: prev?.a_stamina ?? RULES.maxStamina,
        bStamina: prev?.b_stamina ?? RULES.maxStamina,
      }
    : null;
  const winnerSide = fight.winner_id === fight.challenger_id ? "a" : fight.winner_id === fight.opponent_id ? "b" : null;
  const turnsByNumber = new Map<number, FightRound[]>();
  for (const r of ordered) turnsByNumber.set(r.turn ?? r.round, [...(turnsByNumber.get(r.turn ?? r.round) ?? []), r]);
  const myCounter = mySide === "a" ? fight.a_counter : mySide === "b" ? fight.b_counter : false;
  const forfeitAt = forfeitAvailableAt(fight);
  const windowText = fight.turn_seconds < 3600 ? `${Math.round(fight.turn_seconds / 60) || 1} minute${fight.turn_seconds >= 120 ? "s" : ""}` : `${Math.round(fight.turn_seconds / 3600)} hours`;
  const twist = isRuleKey(fight.rule_key) && fight.rule_key !== "standard" ? WEEKLY_RULES[fight.rule_key] : null;
  const real = fight.mode === "live" || fight.mode === "card";
  const [{ data: tauntRow }, { data: grudge }, { data: calls }] = await Promise.all([
    fight.status === "finished" && real ? supabase.from("fight_taunts").select("*").eq("fight_id", fight.id).maybeSingle() : Promise.resolve({ data: null }),
    fight.grudge_id ? supabase.from("grudges").select("*").eq("id", fight.grudge_id).maybeSingle<Grudge>() : Promise.resolve({ data: null }),
    fight.status === "active" && real ? supabase.from("predictions").select("user_id, pick").eq("fight_id", fight.id).eq("turn", fight.current_round) : Promise.resolve({ data: null }),
  ]);
  const callsA = (calls ?? []).filter((c) => c.pick === "a").length;
  const callsB = (calls ?? []).filter((c) => c.pick === "b").length;
  const myCall = (calls ?? []).find((c) => c.user_id === me.id)?.pick as "a" | "b" | undefined;
  const iWon = fight.status === "finished" && fight.winner_id === me.id;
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
        {fight.quick ? <span className="chip bg-p2 text-white">Quick fight: 1 minute a turn</span> : null}
        {grudge ? <span className="chip bg-blood text-white">Grudge match, game {Math.min(grudge.games + (fight.status === "finished" ? 0 : 1), 5)}: {grudge.a_id === fight.challenger_id ? `${grudge.a_wins}–${grudge.b_wins}` : `${grudge.b_wins}–${grudge.a_wins}`}</span> : null}
        {twist ? <span className="chip bg-bruise text-white" title={twist.blurb}>{twist.label}</span> : null}
        {fight.status === "active" && fight.quick ? <TurnClock until={forfeitAt.toISOString()} label="Clock" /> : null}
      </div>

      <Arena
        fightId={fight.id}
        status={fight.status}
        turn={fight.current_round}
        a={{ handle: a.handle, name: name(a), respect: a.respect, skills: fight.a_skills, isYou: mySide === "a" }}
        b={{
          handle: b.handle,
          name: name(b),
          respect: b.respect,
          skills: fight.b_skills,
          isYou: mySide === "b",
          tag: fight.mode === "house" ? "House" : fight.mode === "ghost" ? "Ghost" : undefined,
        }}
        aState={{ hp: fight.a_hp ?? fight.a_max_hp ?? 100, maxHp: fight.a_max_hp ?? 100, stamina: fight.a_stamina ?? RULES.maxStamina }}
        bState={{ hp: fight.b_hp ?? fight.b_max_hp ?? 100, maxHp: fight.b_max_hp ?? 100, stamina: fight.b_stamina ?? RULES.maxStamina }}
        before={before}
        beats={turnBeats.map((r) => ({ ...r, turn: r.turn ?? r.round, beat: r.beat ?? 1, tags: r.tags ?? [] })) as ArenaBeat[]}
        result={fight.status === "finished" ? { winner: winnerSide, reason: fight.end_reason ?? "decision" } : null}
      />

      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-6">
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
            myLockedCombo ? (
              <section className="card-game-lg flex flex-wrap items-center gap-5 p-5">
                <div className="relative flex gap-1.5">
                  {myLockedCombo.map((m, i) => (
                    <span key={i} className="flex size-14 items-center justify-center rounded-xl border-[3px] border-ink" style={{ background: MOVE_COLOR[m], boxShadow: "3px 3px 0 #000" }}>
                      <MoveIcon move={m} size={30} />
                    </span>
                  ))}
                  <span className="game absolute -right-4 -top-3 rotate-12 rounded-lg border-[3px] border-ink bg-p2 px-2 py-0.5 text-xs text-white" style={{ boxShadow: "2px 2px 0 #000" }}>
                    Thrown
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="game text-xl">Waiting for {name(opponent)}</p>
                  <p className="mt-1 text-sm font-medium text-muted">
                    You threw {myLockedCombo.map((m) => MOVE_INFO[m].label.toLowerCase()).join(", ")}. The turn plays out the moment they throw theirs.
                  </p>
                  {forfeitAt.getTime() <= Date.now() ? (
                    <ActionForm action={forfeit} className="mt-3">
                      <input type="hidden" name="fight_id" value={fight.id} />
                      <p className="mb-2 text-sm font-bold">They&apos;ve been silent for over {windowText}.</p>
                      <SubmitButton pending="Claiming…">Claim win by forfeit</SubmitButton>
                    </ActionForm>
                  ) : (
                    <p className="mt-2 text-xs font-medium text-muted">No answer within {windowText} and you can claim the win.</p>
                  )}
                </div>
              </section>
            ) : (
              <ComboBuilder
                key={fight.current_round}
                fightId={fight.id}
                turn={fight.current_round}
                stamina={(mySide === "a" ? fight.a_stamina : fight.b_stamina) ?? 0}
                skills={mySide === "a" ? fight.a_skills : fight.b_skills}
                counterReady={myCounter}
                discovered={discovered}
                rule={fight.rule_key}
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
          {foundHere.length ? <PagesFound pages={foundHere} /> : null}

          {fight.status === "finished" && mySide ? (
            <section className="card-game space-y-4 p-4" aria-labelledby="after">
              <h2 id="after" className="game text-lg">{iWon ? "Tell everyone" : "Show them what happened"}</h2>
              <ShareFight
                path={`/r/${fight.id}?from=${me.handle}`}
                text={iWon ? `I just beat ${name(opponent)} on Undercard.` : `${name(opponent)} got me on Undercard. Watch it.`}
              />
              {tauntRow ? (
                <p className="rounded-xl border-2 border-ink bg-paper px-3 py-2 font-semibold">
                  {tauntRow.from_id === me.id ? "You said" : `${name(people.get(tauntRow.from_id as string))} says`}: “{tauntRow.line as string}”
                </p>
              ) : iWon && real ? (
                <ActionForm action={taunt} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="fight_id" value={fight.id} />
                  <label htmlFor="line" className="text-sm font-bold">Last word:</label>
                  <select id="line" name="line" className="field w-auto max-w-full py-1.5 text-sm">
                    {Object.entries(TAUNTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <SubmitButton variant="quiet" pending="…" className="py-1.5 text-sm">Send to {name(opponent)}</SubmitButton>
                </ActionForm>
              ) : null}
            </section>
          ) : null}

          {fight.status === "active" && real && !mySide ? (
            <section className="card-game overflow-hidden" aria-labelledby="call">
              <div className="flex items-center justify-between gap-2 border-b-[3px] border-ink bg-ink px-4 py-2">
                <h2 id="call" className="game text-base text-paper">Who takes turn {fight.current_round}?</h2>
                <span className="text-xs font-bold text-paper/80">{callsA + callsB} {callsA + callsB === 1 ? "call" : "calls"}</span>
              </div>
              <div className="p-4">
                {myCall ? (
                  <p className="font-bold">You called {myCall === "a" ? name(a) : name(b)}. The crowd: {name(a)} {callsA}, {name(b)} {callsB}.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {(["a", "b"] as const).map((side) => (
                      <ActionForm key={side} action={predictTurn}>
                        <input type="hidden" name="fight_id" value={fight.id} />
                        <input type="hidden" name="pick" value={side} />
                        <SubmitButton pending="…" className={`w-full py-3 ${side === "a" ? "!bg-p1" : ""}`}>{side === "a" ? name(a) : name(b)}</SubmitButton>
                      </ActionForm>
                    ))}
                  </div>
                )}
                <p className="mt-2 text-xs font-medium text-muted">Whoever deals more damage over the turn&apos;s three beats takes it. Right calls count as reads on your profile.</p>
              </div>
            </section>
          ) : null}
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

          {ordered.length ? (
            <section aria-labelledby="log">
              <h2 id="log" className="panel">Combat feed</h2>
              <div className="space-y-3">
                {[...turnsByNumber.entries()].reverse().map(([t, rs]) => (
                  <div key={t} className="card-game overflow-hidden">
                    <p className="game border-b-2 border-ink/10 bg-paper px-3 py-1 text-xs text-muted">Turn {t}</p>
                    <ol className="divide-y-2 divide-ink/5">
                      {rs.map((r) => (
                        <li key={r.round} className="flex items-center gap-2 px-3 py-2">
                          <MoveToken move={r.move_a} size={26} />
                          <span className={`game w-12 text-center text-[0.65rem] ${r.exchange === "a" ? "text-p1" : r.exchange === "b" ? "text-p2" : "text-muted"}`}>
                            {r.exchange === "a" ? "◀ hit" : r.exchange === "b" ? "hit ▶" : r.exchange === "trade" ? "trade" : "miss"}
                          </span>
                          <MoveToken move={r.move_b} size={26} />
                          <span className="ml-auto text-right text-xs font-bold tabular-nums">
                            {r.damage_to_a ? <span className="block text-p1">−{r.damage_to_a}</span> : null}
                            {r.damage_to_b ? <span className="block text-p2">−{r.damage_to_b}</span> : null}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section aria-labelledby="your-combos">
            <h2 id="your-combos" className="panel">Secret combos</h2>
            <ul className="card-game divide-y-2 divide-ink/5 overflow-hidden">
              {(Object.keys(NAMED_COMBOS) as NamedCombo[]).map((k) => {
                const found = discovered.includes(k);
                return (
                  <li key={k} className="flex items-center justify-between gap-2 px-3 py-2">
                    <span className={`game text-sm ${found ? "" : "text-muted"}`}>{found ? NAMED_COMBOS[k].label : "???"}</span>
                    <span className="flex gap-1">
                      {NAMED_COMBOS[k].moves.map((m, i) =>
                        found ? <MoveToken key={i} move={m} size={22} /> : <span key={i} className="size-[22px] rounded-md border-2 border-dashed border-ink/30" />,
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-xs font-medium text-muted">
              Land all three moves of a secret combo in one turn to discover it. Nobody can tell you which they are, except
              someone who already knows.
            </p>
          </section>

          <section aria-labelledby="matchups">
            <h2 id="matchups" className="panel">Matchups</h2>
            <MoveChart compact />
            <p className="mt-3 text-sm text-muted">
              Each turn is three moves. Hits in a row build a combo: +3, then +6. Win a beat with block or feint and your next
              hit counters for +50%.{twist ? ` This fight: ${twist.blurb}` : ""} Stamina refills {RULES.staminaRegen} a beat; a move you can&apos;t afford becomes a stumble.
              After {RULES.maxTurns} turns the judges decide on health left.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
