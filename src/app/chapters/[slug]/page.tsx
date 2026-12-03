import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FightRow } from "@/components/fight-row";
import { FighterAvatar } from "@/components/game-ui";
import { LEADER_AWAY_DAYS, leaderIsAway, successorOf } from "@/lib/game/safety";
import { answerAsk, askToJoin, claimChapter, handOverChapter, leaveChapter, removeMember, rotateInvite, updateChapter, withdrawAsk } from "@/app/actions/chapters";
import { startCard } from "@/app/actions/daily";
import { FightCardBracket } from "@/components/fight-card-bracket";
import { WarPanel } from "@/components/war-panel";
import { closeFinishedWars, warsFor } from "@/lib/game/wars";
import { currentWeekStart } from "@/lib/week";
import type { FightCard, FightCardMatch } from "@/lib/types";
import { requireFighter } from "@/lib/auth";
import { name } from "@/lib/format";
import { profilesById } from "@/lib/queries";
import type { Chapter, ChapterMember, Fight } from "@/lib/types";

export const metadata: Metadata = { title: "Chapter" };

export default async function ChapterPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { supabase, profile: me } = await requireFighter();
  const { data: chapter } = await supabase.from("chapters").select("*").eq("slug", slug).maybeSingle<Chapter>();
  if (!chapter) notFound();

  const [{ data: membersData }, { data: invite }, { data: fightsData }] = await Promise.all([
    supabase.from("chapter_members").select("*").eq("chapter_id", chapter.id),
    supabase.from("chapter_invites").select("code").eq("chapter_id", chapter.id).maybeSingle(), // RLS: members only
    supabase.from("fights").select("*").eq("chapter_id", chapter.id).order("last_action_at", { ascending: false }).limit(15),
  ]);
  const members = (membersData as ChapterMember[] | null) ?? [];
  const fights = (fightsData as Fight[] | null) ?? [];
  const { data: card } = await supabase
    .from("fight_cards")
    .select("*")
    .eq("chapter_id", chapter.id)
    .eq("week_start", currentWeekStart())
    .maybeSingle<FightCard>();
  const { data: matchData } = card
    ? await supabase.from("fight_card_matches").select("*").eq("card_id", card.id)
    : { data: [] };
  const matches = (matchData ?? []) as FightCardMatch[];
  const people = await profilesById(supabase, [
    ...members.map((m) => m.user_id),
    ...fights.flatMap((f) => [f.challenger_id, f.opponent_id]),
    ...matches.flatMap((m) => [m.a_id ?? "", m.b_id ?? ""]),
  ]);
  const roster = members
    .map((m) => ({ ...m, profile: people.get(m.user_id)! }))
    .filter((m) => m.profile)
    .sort((x, y) => y.profile.respect - x.profile.respect);

  const mine = members.find((m) => m.user_id === me.id);
  const isLeader = mine?.role === "leader";
  // RLS: the leader sees requests to this chapter; anyone else sees only their own.
  const { data: asksData } = await supabase.from("chapter_requests").select("id, user_id, message, created_at").eq("chapter_id", chapter.id).eq("status", "pending").order("created_at", { ascending: true });
  const asks = (asksData ?? []) as { id: string; user_id: string; message: string | null; created_at: string }[];
  const myAsk = asks.find((r) => r.user_id === me.id);
  const askers = isLeader ? await profilesById(supabase, asks.map((r) => r.user_id)) : new Map();
  const leaderProfile = people.get(chapter.leader_id) ?? null;
  const leaderAway = leaderIsAway(leaderProfile);
  const successor = mine && !isLeader && leaderAway ? await successorOf(chapter.id, chapter.leader_id) : null;
  const { data: myMembership } = mine ? { data: mine } : await supabase.from("chapter_members").select("chapter_id").eq("user_id", me.id).maybeSingle();
  await closeFinishedWars();
  const wars = chapter.is_house ? [] : await warsFor(chapter.id);
  const otherIds = [...new Set(wars.flatMap((w) => [w.chapter_a, w.chapter_b]))];
  const { data: otherChapters } = otherIds.length ? await supabase.from("chapters").select("id, name, slug").in("id", otherIds) : { data: [] };
  const others = new Map(((otherChapters ?? []) as Pick<Chapter, "id" | "name" | "slug">[]).map((c) => [c.id, c]));

  return (
    <div className="grid gap-12 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-12">
        <header>
          <h1 className="display-pop break-words text-[clamp(2.75rem,9vw,5.5rem)]">{chapter.name}</h1>
          {chapter.motto ? <p className="mt-3 text-xl">{chapter.motto}</p> : null}
        </header>

        {!chapter.is_house ? (
          <section aria-labelledby="card">
            <h2 id="card" className="panel">This week&apos;s fight card</h2>
            {card ? (
              <FightCardBracket card={card} matches={matches} people={people} />
            ) : (
              <div className="card-game p-5" style={{ background: "#fff4c2" }}>
                <p className="font-bold">
                  A knockout bracket of the chapter&apos;s top {members.length >= 8 ? 8 : 4} fighters by respect. Bracket fights start
                  straight away and count on everyone&apos;s record. The winner earns the Card champion scar.
                </p>
                {isLeader ? (
                  members.length >= 4 ? (
                    <ActionForm action={startCard} className="mt-4">
                      <SubmitButton pending="Drawing the bracket…">Start this week&apos;s fight card</SubmitButton>
                    </ActionForm>
                  ) : (
                    <p className="mt-3 text-sm font-medium text-muted">
                      You need {4 - members.length} more {4 - members.length === 1 ? "member" : "members"}. Hand out the invite code.
                    </p>
                  )
                ) : (
                  <p className="mt-3 text-sm font-medium text-muted">The chapter leader starts it once a week.</p>
                )}
              </div>
            )}
          </section>
        ) : null}

        {!chapter.is_house ? <WarPanel chapter={chapter} wars={wars} others={others} isLeader={isLeader} /> : null}

        <section aria-labelledby="rules">
          <h2 id="rules" className="panel">House rules</h2>
          {chapter.house_rules.length ? (
            <ol className="card-game list-decimal space-y-2 py-4 pl-10 pr-4 text-lg font-medium marker:font-bold marker:text-p2">
              {chapter.house_rules.map((r, i) => <li key={i}>{r}</li>)}
            </ol>
          ) : (
            <p className="mt-3 text-muted">{isLeader ? "You haven't written any yet. Add them on the right." : "None written yet."}</p>
          )}
        </section>

        <section aria-labelledby="roster">
          <h2 id="roster" className="panel">Roster</h2>
          <ul className="space-y-3">
            {roster.map((m) => (
              <li key={m.user_id} className="card-game flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
                <span className="flex min-w-0 items-center gap-3">
                  <FighterAvatar handle={m.profile.handle} face={m.profile.avatar_style} size={40} />
                  <Link href={`/fighters/${m.profile.handle}`} className="font-semibold hover:text-p2">{name(m.profile)}</Link>
                  {m.role === "leader" ? <span className="chip bg-volt">Leader</span> : null}
                </span>
                <span className="flex items-baseline gap-4 text-sm">
                  <span className="tabular-nums text-muted">{m.profile.wins}–{m.profile.losses}–{m.profile.draws}</span>
                  <span className="font-semibold tabular-nums">{m.profile.respect}</span>
                  {isLeader && m.user_id !== me.id ? (
                    <form action={removeMember}>
                      <input type="hidden" name="user_id" value={m.user_id} />
                      <button className="text-muted underline underline-offset-2 hover:text-blood">Remove</button>
                    </form>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="chapter-fights">
          <h2 id="chapter-fights" className="panel">Fights inside the chapter</h2>
          {fights.length ? (
            <ul className="space-y-3">{fights.map((f) => <FightRow key={f.id} fight={f} viewerId={me.id} people={people} />)}</ul>
          ) : (
            <p className="mt-3 text-muted">No fights between members yet.</p>
          )}
        </section>
      </div>

      <aside className="space-y-10">
        {chapter.is_house ? (
          <section className="card-game p-4">
            <h2 className="game text-lg">The house gym</h2>
            <p className="mt-1 text-sm font-medium text-muted">Nobody joins The Basement. Everyone trains here.</p>
            <Link href="/gym" className="btn mt-4 w-full">Spar now</Link>
          </section>
        ) : mine && invite ? (
          <section aria-labelledby="invite">
            <h2 id="invite" className="panel">Invite code</h2>
            <p className="game mt-1 select-all rounded-xl border-[3px] border-dashed border-ink bg-volt-soft px-3 py-2 text-center text-2xl tracking-wider">{invite.code}</p>
            <p className="mt-2 text-sm text-muted">Hand it over in person. Anyone with this code can join.</p>
            {isLeader ? (
              <form action={rotateInvite} className="mt-3">
                <button className="btn-quiet">Issue a new code</button>
              </form>
            ) : null}
          </section>
        ) : myAsk ? (
          <section className="card-game p-4">
            <h2 className="game text-lg">You asked to join</h2>
            <p className="mt-1 text-sm font-medium text-muted">The leader will let you in or turn you away. You&apos;ll get a notification either way.</p>
            <form action={withdrawAsk} className="mt-3">
              <input type="hidden" name="request_id" value={myAsk.id} />
              <button className="text-sm font-bold text-muted underline underline-offset-4">Withdraw request</button>
            </form>
          </section>
        ) : !myMembership ? (
          <section className="card-game overflow-hidden" aria-labelledby="ask">
            <h2 id="ask" className="game border-b-[3px] border-ink bg-ink px-4 py-2.5 text-lg text-paper">Want in?</h2>
            <ActionForm action={askToJoin} className="space-y-3 p-4">
              <input type="hidden" name="chapter_id" value={chapter.id} />
              <label htmlFor="message" className="label">A line to the leader (optional)</label>
              <input id="message" name="message" maxLength={140} className="field" placeholder="Who you are, why this crew" />
              <SubmitButton className="w-full" pending="Asking…">Ask to join</SubmitButton>
              <p className="text-xs font-medium text-muted">Got an invite code? <Link href="/chapters" className="underline">Enter it here</Link> and walk straight in.</p>
            </ActionForm>
          </section>
        ) : (
          <section>
            <h2 className="panel">Members only</h2>
            <p className="mt-3 text-muted">You&apos;re in another chapter. Leave it before asking to join this one.</p>
          </section>
        )}

        {successor === me.id ? (
          <section className="card-game p-4" style={{ background: "#fff6cc" }}>
            <h2 className="game text-lg">Your leader has gone quiet</h2>
            <p className="mt-1 text-sm font-medium">
              {leaderProfile ? name(leaderProfile) : "The leader"} hasn&apos;t been seen for over {LEADER_AWAY_DAYS} days. You&apos;re the
              longest-standing member who&apos;s still around, so you can take over.
            </p>
            <ActionForm action={claimChapter} className="mt-3">
              <SubmitButton className="w-full" pending="…">Lead the chapter</SubmitButton>
            </ActionForm>
          </section>
        ) : mine && !isLeader && leaderAway ? (
          <p className="card-game p-4 text-sm font-medium">The leader has gone quiet. The longest-standing active member can take over the chapter from this page.</p>
        ) : null}

        {isLeader && members.length > 1 ? (
          <section className="card-game p-4" aria-labelledby="handover">
            <h2 id="handover" className="game text-lg">Hand the chapter over</h2>
            <p className="mt-1 text-sm font-medium text-muted">Pass leadership to another member. You stay in the chapter.</p>
            <ActionForm action={handOverChapter} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <label htmlFor="new-leader" className="sr-only">New leader</label>
              <select id="new-leader" name="user_id" required className="field flex-1" defaultValue="">
                <option value="" disabled>Pick a member</option>
                {members.filter((m) => m.user_id !== me.id).map((m) => (
                  <option key={m.user_id} value={m.user_id}>{name(people.get(m.user_id))}</option>
                ))}
              </select>
              <SubmitButton variant="quiet" pending="…">Hand over</SubmitButton>
            </ActionForm>
          </section>
        ) : null}

        {isLeader ? (
          <section aria-labelledby="asks">
            <h2 id="asks" className="panel">Asking to join {asks.length ? `(${asks.length})` : ""}</h2>
            {asks.length ? (
              <ul className="mt-3 space-y-3">
                {asks.map((r) => {
                  const p = askers.get(r.user_id);
                  return (
                    <li key={r.id} className="card-game p-3">
                      <div className="flex items-center gap-2.5">
                        {p ? <FighterAvatar handle={p.handle} face={p.avatar_style} size={40} /> : null}
                        <div className="min-w-0 flex-1">
                          {p ? <Link href={`/fighters/${p.handle}`} className="game block truncate hover:text-p2">{name(p)}</Link> : null}
                          {p ? <p className="text-xs font-semibold text-muted">{p.respect} respect · {p.wins}–{p.losses}</p> : null}
                        </div>
                      </div>
                      {r.message ? <p className="mt-2 text-sm font-medium">“{r.message}”</p> : null}
                      <div className="mt-2 flex gap-2">
                        <ActionForm action={answerAsk}>
                          <input type="hidden" name="request_id" value={r.id} />
                          <input type="hidden" name="answer" value="accept" />
                          <SubmitButton className="px-3 py-1.5 text-sm" pending="…">Let them in</SubmitButton>
                        </ActionForm>
                        <ActionForm action={answerAsk}>
                          <input type="hidden" name="request_id" value={r.id} />
                          <input type="hidden" name="answer" value="decline" />
                          <SubmitButton variant="quiet" className="px-3 py-1.5 text-sm" pending="…">Turn away</SubmitButton>
                        </ActionForm>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted">Nobody&apos;s asking right now. Requests show up here and in your inbox.</p>
            )}
          </section>
        ) : null}

        {isLeader ? (
          <section aria-labelledby="edit">
            <h2 id="edit" className="panel">Edit chapter</h2>
            <ActionForm action={updateChapter} className="mt-3 space-y-3">
              <div>
                <label htmlFor="motto" className="label">Motto</label>
                <input id="motto" name="motto" maxLength={120} defaultValue={chapter.motto ?? ""} className="field" />
              </div>
              <div>
                <label htmlFor="house_rules" className="label">House rules, one per line</label>
                <textarea
                  id="house_rules"
                  name="house_rules"
                  rows={6}
                  defaultValue={chapter.house_rules.join("\n")}
                  className="field"
                />
                <p className="mt-1 text-sm text-muted">Up to 10 rules, 100 characters each.</p>
              </div>
              <SubmitButton pending="Saving…">Save</SubmitButton>
            </ActionForm>
          </section>
        ) : null}

        {mine ? (
          <section>
            <form action={leaveChapter}>
              <button className="text-sm font-semibold text-muted underline underline-offset-4 hover:text-blood">
                {isLeader ? "Leave and hand over the chapter" : "Leave this chapter"}
              </button>
            </form>
          </section>
        ) : null}
      </aside>
    </div>
  );
}
