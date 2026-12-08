import Link from "next/link";
import { SoundControls } from "@/components/sound-controls";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FightLive } from "@/components/fight-live";
import { FightStoryPanel } from "@/components/fight-story";
import { hitPartsText } from "@/lib/game/explain-text";
import { fightLabels, fightStory } from "@/lib/game/story";
import { FightCrowd } from "@/components/fight-crowd";
import { AFTER_BELL_MINUTES, crowdTotals } from "@/lib/game/crowd";
import { MoveToken } from "@/components/game-ui";
import { Result, decisionWhy } from "@/components/fight-hud";
import { RingGuide } from "@/components/ring-guide";
import { Arena } from "@/components/arena/arena";
import { stepsFromRows } from "@/lib/game/steps";
import { FightStage } from "@/components/arena/turn-planner";
import { getReview } from "@/lib/game/reviews";
import { FightReviewPanel } from "@/components/fight-review";
import type { Key } from "@/lib/i18n/dict";
import { getT, type Translator } from "@/lib/i18n/server";
import { accept, cancel, challenge, decline, forfeit } from "@/app/actions/fights";
import { sparHouse, towel } from "@/app/actions/daily";
import { ghostTells } from "@/lib/game/bots";
import { loadGhostModel } from "@/lib/game/opponents";
import { myFiles, receivedFiles } from "@/lib/game/intel";
import { rumourText, visibleRumours } from "@/lib/game/rumours";
import { LoadoutIntel, QualityPips, Tells, VerdictChip, VerifiedStamp } from "@/components/street-ui";
import { usableSkills } from "@/lib/game/skills";
import { requireFighter } from "@/lib/auth";
import { NAMED_COMBOS, WEEKLY_RULES, edgesFor, isRuleKey, newBoard, type Board, type NamedCombo, type Side } from "@/lib/game/engine";
import { boardOf, exchangeStatus, forfeitAvailableAt } from "@/lib/game/fight-service";
import { fightEdges } from "@/lib/game/board";
import { TAUNTS } from "@/lib/game/taunts";
import { predictTurn, taunt } from "@/app/actions/social";
import { ShareFight, TurnClock } from "@/components/social-ui";
import type { Grudge } from "@/lib/types";
import { name, ago } from "@/lib/format";
import { profilesById } from "@/lib/queries";
import { isLorePage } from "@/lib/cult";
import { PagesFound } from "@/components/cult-ui";
import type { Fight, FightRound, Item, Profile } from "@/lib/types";
import { isRackTier, rackDrop } from "@/lib/game/racks";
import { RackDropPanel } from "@/components/rack-ui";
import { LEARNER_FIGHTS } from "@/lib/game/first-night";

export const metadata: Metadata = { title: "Fight" };

export default async function FightPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, profile: me } = await requireFighter();
  const t = await getT();

  const { data: fight } = await supabase.from("fights").select("*").eq("id", id).maybeSingle<Fight>();
  if (!fight) notFound();

  const [people, roundsRes, discRes] = await Promise.all([
    profilesById(supabase, [fight.challenger_id, fight.opponent_id]),
    supabase.from("fight_rounds").select("*").eq("fight_id", id).order("round", { ascending: false }),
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
  // What the challenger would snapshot into a_skills if you accepted now. Called-out fighter only.
  const challengerKit = fight.status === "pending" && mySide === "b" ? await usableSkills(a) : null;
  const board = boardOf(fight);
  // Mind games: it's your move until you've locked in this exchange, whoever has the initiative.
  const exchange = fight.simultaneous && fight.status === "active" && mySide ? await exchangeStatus(fight, me.id) : null;
  const myMove = fight.status === "active" && mySide !== null && (exchange ? !exchange.mine : board.toMove === mySide);

  // The last two turns (your move and their answer) for the ring replay, and the board just before them.
  const ordered = [...rounds].sort((x, y) => x.round - y.round);
  const allSteps = stepsFromRows(ordered, board);
  const lastTurn = allSteps.at(-1)?.turn ?? 0;
  const turnSteps = allSteps.filter((st) => st.turn >= lastTurn - 1);
  const prevStep = allSteps.filter((st) => st.turn < lastTurn - 1).at(-1);
  const before: Board | null = turnSteps.length ? (prevStep?.board ?? newBoard(fight.a_max_hp ?? 100, fight.b_max_hp ?? 100)) : null;
  const winnerSide = fight.winner_id === fight.challenger_id ? "a" : fight.winner_id === fight.opponent_id ? "b" : null;
  const turnsByNumber = new Map<number, typeof allSteps>();
  for (const st of allSteps) turnsByNumber.set(st.turn, [...(turnsByNumber.get(st.turn) ?? []), st]);
  const forfeitAt = forfeitAvailableAt(fight);
  const windowMinutes = Math.round(fight.turn_seconds / 60) || 1;
  const windowText = fight.turn_seconds < 3600 ? (windowMinutes === 1 ? t("fp.minutes.one") : t("fp.minutes", { n: windowMinutes })) : t("fp.hours", { n: Math.round(fight.turn_seconds / 3600) });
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
  const modeLabel = t(`fp.mode.${fight.mode}`);

  const fighterA = { handle: a.handle, name: name(a), respect: a.respect, skills: fight.a_skills, isYou: mySide === "a", avatar_style: a.avatar_style, style: fight.a_style };
  const fighterB = {
          handle: b.handle,
          name: name(b),
          respect: b.respect,
          skills: fight.b_skills,
          isYou: mySide === "b",
          avatar_style: b.avatar_style,
          style: fight.b_style,
          tag: (fight.mode === "house" ? "House" : fight.mode === "ghost" ? "Ghost" : undefined) as "House" | "Ghost" | undefined,
        };


  const arenaProps = {
    fightId: fight.id,
    status: fight.status,
    turn: fight.current_round,
    toMove: board.toMove,
    a: fighterA,
    b: fighterB,
    board,
    before,
    steps: turnSteps,
    result: fight.status === "finished" ? { winner: winnerSide as Side | null, reason: fight.end_reason ?? "decision" } : null,
  };
  // The rack: did this win take the piece at this tier, or had somebody already taken it?
  const rackTier = fight.tier ?? 1;
  const { data: rackItem } = fight.mode === "house" && fight.status === "finished" && fight.winner_id === me.id && b.is_house && isRackTier(rackTier)
    ? await supabase.from("items").select("*").eq("fighter_handle", b.handle.toLowerCase()).eq("tier", rackTier).maybeSingle<Item>()
    : { data: null };
  const drop = rackDrop(fight, rackItem ?? null, me.id);
  const { data: rackHolder } = drop?.kind === "taken" && drop.holderId
    ? await supabase.from("profiles").select("*").eq("id", drop.holderId).maybeSingle<Profile>()
    : { data: null };
  // The coach rides along in your first few Basement fights. In the first two
  // (this one not counted) the fight is kept small: basic moves only, no Surge,
  // no trap, a short sidebar and a short result.
  const { count: myFinished } = fight.mode === "house" && mySide === "a"
    ? await supabase.from("fights").select("id", { count: "exact", head: true }).eq("challenger_id", me.id).eq("status", "finished").neq("id", fight.id)
    : { count: 99 };
  const coach = fight.mode === "house" && myMove && (myFinished ?? 99) < 5;
  const learner = fight.mode === "house" && (myFinished ?? 99) < LEARNER_FIGHTS;
  // Your armed trap: only you can read what it's for (RLS on fight_traps).
  const { data: myTrap } = fight.status === "active" && mySide && board[mySide].trap
    ? await supabase.from("fight_traps").select("action").eq("fight_id", fight.id).eq("side", mySide).maybeSingle<{ action: string }>()
    : { data: null };
  const crowd = practice ? {} : await crowdTotals(fight.id);
  // Told from your side, or from the loser's if you were only watching.
  const storySide: Side = mySide ?? (fight.winner_id === fight.challenger_id ? "b" : "a");
  // Revenge: the winner lost the last fight these two had.
  const { data: lastBetween } = fight.status === "finished" && winnerSide && fight.mode === "live"
    ? await supabase
        .from("fights")
        .select("winner_id")
        .eq("status", "finished")
        .eq("mode", "live")
        .or(`and(challenger_id.eq.${fight.challenger_id},opponent_id.eq.${fight.opponent_id}),and(challenger_id.eq.${fight.opponent_id},opponent_id.eq.${fight.challenger_id})`)
        .lt("finished_at", fight.finished_at ?? new Date().toISOString())
        .order("finished_at", { ascending: false })
        .limit(1)
    : { data: null };
  const revenge = !!lastBetween?.[0]?.winner_id && lastBetween[0].winner_id !== fight.winner_id;
  const story = fight.status === "finished" ? fightStory([...rounds].reverse(), { a: fight.a_max_hp ?? 100, b: fight.b_max_hp ?? 100 }) : null;
  const labels = story ? fightLabels(story, winnerSide, { revenge }) : [];
  const review = fight.status === "finished" && mySide ? await getReview(fight, me.id).catch(() => null) : null;
  const waitingPanel =
    fight.status !== "active" || !mySide ? null : practice && mySide === "b" ? (
      <div className="px-4 py-3">
        <p className="game text-base">{t("wait.ghost")}</p>
        <p className="text-sm font-medium text-muted">{t("wait.ghostText")}</p>
      </div>
    ) : (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="game text-base">{exchange ? t("mind.waiting", { name: name(opponent) }) : t("wait.toMove", { name: name(opponent) })}</p>
          <p className="text-sm font-medium text-muted">
            {t("wait.text")} {real ? t("wait.notify") : ""}
          </p>
          {fight.quick ? <p className="text-xs font-medium text-muted">{t("blitz.rule")}</p> : real && forfeitAt.getTime() > Date.now() ? <p className="text-xs font-medium text-muted">{t("wait.forfeitSoon", { time: windowText })}</p> : null}
          {myTrap ? <p className="mt-1 text-sm font-bold text-bruise">{t("trap.yours", { a: t(`act.${myTrap.action}` as Key) })}</p> : null}
        </div>
        {real && !fight.quick && forfeitAt.getTime() <= Date.now() ? (
          <ActionForm action={forfeit}>
            <input type="hidden" name="fight_id" value={fight.id} />
            <SubmitButton pending={t("wait.claiming")}>{t("wait.claim")}</SubmitButton>
          </ActionForm>
        ) : null}
      </div>
    );

  // In your own live fight the top menu hides (globals.css, fight focus); the
  // "Your fights" chip is the way out and the sound toggles come down here.
  const focus = fight.status === "active" && mySide !== null;

  return (
    <div className="space-y-6">
      <FightLive fightId={fight.id} round={fight.current_round} status={fight.status} />
      {focus ? <span data-fight-focus hidden /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/floor" className="chip hover:bg-volt-soft">
          <span aria-hidden>←</span> {t("fp.yourFights")}
        </Link>
        <span className="chip bg-ink text-paper">{modeLabel}</span>
        {practice && !fight.rated ? <span className="chip bg-volt-soft">{t("fp.unratedToday")}</span> : null}
        {fight.mode === "live" && !fight.rated ? <span className="chip bg-volt-soft" title={t("fp.noRespectWhy")}>{t("fp.noRespect")}</span> : null}
        {fight.quick ? <span className="chip bg-p2 text-white" title={t("blitz.rule")}>{t("blitz.chip")}</span> : null}
        {fight.simultaneous ? <span className="chip bg-bruise text-white">{t("mind.chip")}</span> : null}
        {exchange && !exchange.mine && exchange.theirs ? <span className="chip bg-volt">{t("mind.theyLocked", { name: name(opponent) })}</span> : null}
        {mySide && fight.status !== "pending" && (mySide === "a" ? fight.a_max_hp : fight.b_max_hp)! < (mySide === "a" ? fight.b_max_hp : fight.a_max_hp)! ? (
          <span className="chip bg-blood text-white" title={t("hurt.why")}>
            {t("hurt.chip", { n: (mySide === "a" ? fight.a_max_hp : fight.b_max_hp)!, them: (mySide === "a" ? fight.b_max_hp : fight.a_max_hp)! })}
          </span>
        ) : null}
        {fight.mode === "house" && (fight.tier ?? 1) > 1 ? (
          <span className="chip bg-volt">{fight.tier === 4 ? t("campaign.titleFight") : "★".repeat(fight.tier)}</span>
        ) : null}
        {grudge ? <span className="chip bg-blood text-white">{t("fp.grudge", { g: Math.min(grudge.games + (fight.status === "finished" ? 0 : 1), 5), score: grudge.a_id === fight.challenger_id ? `${grudge.a_wins}–${grudge.b_wins}` : `${grudge.b_wins}–${grudge.a_wins}` })}</span> : null}
        {twist ? <span className="chip bg-bruise text-white" title={twist.blurb}>{twist.label}</span> : null}
        {fight.status === "active" && fight.quick ? <TurnClock until={forfeitAt.toISOString()} label={t("blitz.clock")} blitzFightId={fight.id} /> : null}
        {focus ? (
          <span className="ms-auto">
            <SoundControls />
          </span>
        ) : null}
      </div>

      {myMove && mySide ? (
        <FightStage
          key={fight.current_round}
          coach={coach}
          arena={arenaProps}
          planner={{
            fightId: fight.id,
            board: exchange ? { ...board, toMove: mySide } : board,
            side: mySide,
            blind: exchange ? { first: board.toMove === mySide } : undefined,
            edgesMe: fightEdges(fight)[mySide],
            edgesThem: fightEdges(fight)[mySide === "a" ? "b" : "a"],
            me: mySide === "a" ? fighterA : fighterB,
            them: mySide === "a" ? fighterB : fighterA,
            discovered,
            learner,
          }}
        />
      ) : (
        <Arena {...arenaProps}>{waitingPanel}</Arena>
      )}

      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-6">
          {fight.status === "pending" ? (
            <section className="card-game-lg p-6">
              {mySide === "b" ? (
                <>
                  <p className="game text-2xl">{t("fp.callingYou", { name: name(a) })}</p>
                  <p className="mt-2 text-muted">
                    {t("fp.acceptSub")}
                  </p>
                  {challengerKit ? <LoadoutIntel who={name(a)} keys={challengerKit} /> : null}
                  <div className="mt-5 flex flex-wrap gap-3">
                    <ActionForm action={accept}>
                      <input type="hidden" name="fight_id" value={fight.id} />
                      <SubmitButton pending={t("fp.steppingIn")} className="py-3 text-lg">{t("fp.accept")}</SubmitButton>
                    </ActionForm>
                    <ActionForm action={decline}>
                      <input type="hidden" name="fight_id" value={fight.id} />
                      <SubmitButton variant="quiet" pending="…" className="py-3">{t("fp.decline")}</SubmitButton>
                    </ActionForm>
                  </div>
                </>
              ) : mySide === "a" ? (
                <>
                  <p className="game text-2xl">{t("fp.waitingFor", { name: name(b) })}</p>
                  <p className="mt-2 text-muted">{t("fp.sent", { ago: ago(t.locale, fight.created_at) })}</p>
                  <ActionForm action={cancel} className="mt-5">
                    <input type="hidden" name="fight_id" value={fight.id} />
                    <SubmitButton variant="quiet" pending="…">{t("fp.withdraw")}</SubmitButton>
                  </ActionForm>
                </>
              ) : (
                <p className="text-muted">{t("fp.notAccepted")}</p>
              )}
            </section>
          ) : null}

          {!practice && fight.status !== "pending" ? (
            <FightCrowd
              fightId={fight.id}
              totals={crowd}
              open={fight.status === "active" || (!!fight.finished_at && Date.now() - new Date(fight.finished_at).getTime() < AFTER_BELL_MINUTES * 60_000)}
            />
          ) : null}

          {fight.status === "active" && practice && mySide === "a" ? (
            <ActionForm action={towel}>
              <input type="hidden" name="fight_id" value={fight.id} />
              <button className="text-sm font-bold text-muted underline decoration-2 underline-offset-4 hover:text-p2">
                {t("fp.towel")}
              </button>
            </ActionForm>
          ) : null}

          {fight.status === "finished" ? <Result fight={fight} a={a} b={b} viewerId={me.id} why={decisionWhy(fight, a, b, t)} /> : null}
          {drop && (!learner || drop.kind === "won") ? (
            <RackDropPanel drop={drop} fighter={name(b)} holder={rackHolder ? { handle: rackHolder.handle, label: name(rackHolder) } : null} t={t} />
          ) : null}
          {fight.status === "finished" && learner && mySide ? <LearnerNext won={iWon} them={name(b)} t={t} /> : null}
          {story && !learner ? (
            <FightStoryPanel
              story={story}
              side={storySide}
              names={{ a: name(a), b: name(b) }}
              t={t}
              explain={fight.winner_id !== me.id}
              labels={labels}
            />
          ) : null}
          {review && !learner ? <FightReviewPanel review={review} t={t} /> : null}
          {foundHere.length ? <PagesFound pages={foundHere} /> : null}

          {fight.status === "finished" && mySide ? (
            <section className="card-game space-y-4 p-4" aria-labelledby="after">
              <h2 id="after" className="game text-lg">{iWon ? t("fp.tellEveryone") : t("fp.showThem")}</h2>
              {opponent && real && fight.mode === "live" ? (
                <ActionForm action={challenge}>
                  <input type="hidden" name="handle" value={opponent.handle} />
                  <SubmitButton className="w-full" pending={t("fp.sending")}>{t("fp.rematch", { name: name(opponent) })}</SubmitButton>
                </ActionForm>
              ) : opponent && practice && opponent.is_house ? (
                <ActionForm action={sparHouse}>
                  <input type="hidden" name="handle" value={opponent.handle} />
                  <SubmitButton className="w-full" pending={t("fp.steppingIn")}>{t("fp.runItBack")}</SubmitButton>
                </ActionForm>
              ) : null}
              {!(fight.mode === "ghost" && mySide === "b") && !fight.simultaneous ? (
                <Link href={`/stairwell/new?fight=${fight.id}`} className="btn-quiet block w-full px-4 py-2.5 text-center">
                  {t("fp.stairwell")}
                </Link>
              ) : null}
              <ShareFight
                path={`/r/${fight.id}?from=${me.handle}`}
                text={iWon ? t("fp.shareWon", { name: name(opponent) }) : t("fp.shareLost", { name: name(opponent) })}
              />
              {tauntRow ? (
                <p className="rounded-xl border-2 border-ink bg-paper px-3 py-2 font-semibold">
                  {tauntRow.from_id === me.id
                    ? t("fp.youSaid", { line: tauntRow.line as string })
                    : t("fp.theySay", { name: name(people.get(tauntRow.from_id as string)), line: tauntRow.line as string })}
                </p>
              ) : iWon && real ? (
                <ActionForm action={taunt} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="fight_id" value={fight.id} />
                  <label htmlFor="line" className="text-sm font-bold">{t("fp.lastWord")}</label>
                  <select id="line" name="line" className="field w-auto max-w-full py-1.5 text-sm">
                    {Object.entries(TAUNTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <SubmitButton variant="quiet" pending="…" className="py-1.5 text-sm">{t("fp.sendTo", { name: name(opponent) })}</SubmitButton>
                </ActionForm>
              ) : null}
            </section>
          ) : null}

          {fight.status === "active" && real && !mySide ? (
            <section className="card-game overflow-hidden" aria-labelledby="call">
              <div className="flex items-center justify-between gap-2 border-b-[3px] border-ink bg-ink px-4 py-2">
                <h2 id="call" className="game text-base text-paper">{t("fp.whoAhead", { n: fight.current_round })}</h2>
                <span className="text-xs font-bold text-paper/80">{callsA + callsB === 1 ? t("fp.calls.one") : t("fp.calls", { n: callsA + callsB })}</span>
              </div>
              <div className="p-4">
                {myCall ? (
                  <p className="font-bold">{t("fp.youCalled", { pick: myCall === "a" ? name(a) : name(b), a: name(a), ca: callsA, b: name(b), cb: callsB })}</p>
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
                <p className="mt-2 text-xs font-medium text-muted">{t("fp.callRule", { name: board.toMove === "a" ? name(a) : name(b) })}</p>
              </div>
            </section>
          ) : null}
          {fight.status === "declined" ? <p className="card-game p-5 text-lg font-bold">{t("fp.declined", { name: name(b) })}</p> : null}
          {fight.status === "cancelled" ? <p className="card-game p-5 text-lg font-bold">{t("fp.withdrew", { name: name(a) })}</p> : null}
        </div>

        <aside className="space-y-8">
          {tells.length ? (
            <section aria-labelledby="tells">
              <h2 id="tells" className="panel">{fight.mode === "ghost" ? t("fp.habits") : t("fp.scouting")}</h2>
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
              <h2 id="intel" className="panel">{t("fp.intelOn", { name: name(intelTarget) })}</h2>
              <div className="space-y-3">
                {ownFile[0] ? (
                  <div className="card-game space-y-2 p-4">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-muted">{ownFile[0].fights === 1 ? t("fp.seen.one") : t("fp.seen", { n: ownFile[0].fights })}</p>
                      <QualityPips quality={ownFile[0].quality} samples={ownFile[0].samples} />
                    </div>
                    <Tells tells={ownFile[0].tells} />
                  </div>
                ) : null}
                {givenFresh.map((f) => (
                  <div key={f.id} className="card-game space-y-2 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-muted">{t("fp.from", { name: name(givers.get(f.fromId)) })}</p>
                      <VerifiedStamp />
                    </div>
                    <Tells tells={f.tells} />
                  </div>
                ))}
                {talk.slice(0, 3).map((r) => (
                  <div key={r.id} className="card-game space-y-1.5 p-4">
                    <p className="text-xs font-bold text-muted">{r.author_id === me.id ? t("fp.yourRumour") : t("fp.says", { name: name(givers.get(r.author_id)) })}</p>
                    <p className="font-bold">&ldquo;{rumourText(r, name(intelTarget))}&rdquo;</p>
                    <VerdictChip verdict={r.verdict} createdAt={r.created_at} />
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {ordered.length ? (
            <section aria-labelledby="log">
              <h2 id="log" className="panel">{t("fp.feed")}</h2>
              <div className="space-y-3">
                {[...turnsByNumber.entries()].reverse().map(([turnNo, rs]) => (
                  <div key={turnNo} className="card-game overflow-hidden">
                    <p className="game border-b-2 border-ink/10 bg-paper px-3 py-1 text-xs text-muted">{t("fp.turn", { n: turnNo })}</p>
                    <ol className="divide-y-2 divide-ink/5">
                      {rs.map((st) => (
                        <li key={st.round} className="flex items-center gap-2 px-3 py-2">
                          <span className={`size-2.5 shrink-0 rounded-full border-[1.5px] border-ink ${st.actor === "a" ? "bg-p1" : "bg-p2"}`} aria-hidden />
                          <MoveToken move={st.action} size={24} />
                          <span className="min-w-0 flex-1 truncate text-xs font-bold">{st.actor === "a" ? name(a) : name(b)}: {t(`act.${st.action}` as Key).toLocaleLowerCase(t.locale)}</span>
                          {st.damage ? (
                            <span className="flex shrink-0 flex-col items-end">
                              <span className={`text-xs font-bold tabular-nums ${st.actor === "a" ? "text-p2" : "text-p1"}`}>−{st.damage}</span>
                              <span className="text-[11px] font-semibold text-muted">{hitPartsText(t, st, fight.rule_key === "ropes_week")}</span>
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {learner ? null : (
          <section aria-labelledby="your-combos">
            <h2 id="your-combos" className="panel">{t("fp.combos")}</h2>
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
              {t("fp.combosSub")}
            </p>
          </section>
          )}

          {learner ? (
            <details className="card-game overflow-hidden">
              <summary className="game cursor-pointer px-4 py-2.5 text-base">{t("fp.howRing")}</summary>
              <RingGuide compact />
            </details>
          ) : (
          <section aria-labelledby="how">
            <h2 id="how" className="panel">{t("fp.howRing")}</h2>
            <RingGuide compact />
            {twist ? <p className="mt-2 text-sm font-bold">{t("fp.thisFight", { rule: twist.blurb })}</p> : null}
          </section>
          )}
        </aside>
      </div>
    </div>
  );
}

/** After a learner fight: one way on, instead of the full post-fight report. */
function LearnerNext({ won, them, t }: { won: boolean; them: string; t: Translator }) {
  return (
    <section className="card-game flex flex-wrap items-center gap-3 p-4" style={{ background: "#fff4c2" }}>
      <p className="min-w-0 flex-1 font-bold">
        {won ? t("fp.learnerWon") : t("fp.learnerLost", { name: them })}
      </p>
      <Link href="/" className="btn px-4 py-2 text-sm">{won ? t("fp.whatsNext") : t("fp.backClub")}</Link>
    </section>
  );
}
