import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar } from "@/components/game-ui";
import { PushToggle } from "@/components/push-toggle";
import { MarkRead } from "@/components/mark-read";
import { respondGrudgeAction, respondMentorAction, respondWarAction } from "@/app/actions/social";
import { requireFighter } from "@/lib/auth";
import { name, timeAgo } from "@/lib/format";
import { profilesById } from "@/lib/queries";
import type { ChapterWar, Grudge, Mentorship, Notification } from "@/lib/types";

export const metadata: Metadata = { title: "Inbox" };
export const dynamic = "force-dynamic";

export default async function Inbox() {
  const { supabase, profile: me } = await requireFighter();
  const [{ data: notes }, { data: grudgeOffers }, { data: mentorOffer }, { data: membership }] = await Promise.all([
    supabase.from("notifications").select("*").eq("user_id", me.id).order("created_at", { ascending: false }).limit(60),
    supabase.from("grudges").select("*").eq("b_id", me.id).eq("status", "offered"),
    supabase.from("mentorships").select("*").eq("mentee_id", me.id).eq("status", "offered").maybeSingle<Mentorship>(),
    supabase.from("chapter_members").select("chapter_id, role").eq("user_id", me.id).maybeSingle(),
  ]);
  const { data: wars } = membership?.role === "leader"
    ? await supabase.from("chapter_wars").select("*").eq("chapter_b", membership.chapter_id).eq("status", "declared")
    : { data: [] };
  const list = (notes ?? []) as Notification[];
  const offers = (grudgeOffers ?? []) as Grudge[];
  const warList = (wars ?? []) as ChapterWar[];
  const people = await profilesById(supabase, [...offers.map((g) => g.a_id), mentorOffer?.mentor_id ?? ""]);
  const { data: chapters } = warList.length
    ? await supabase.from("chapters").select("id, name, slug").in("id", warList.map((w) => w.chapter_a))
    : { data: [] };
  const unread = list.filter((n) => !n.read_at).length;
  const waiting = offers.length + (mentorOffer ? 1 : 0) + warList.length;

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <MarkRead unread={unread} />
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="display-pop text-5xl sm:text-6xl">Inbox</h1>
        {unread ? <span className="chip bg-p2 text-white">{unread} new</span> : null}
      </header>

      <PushToggle />

      {waiting ? (
        <section aria-labelledby="waiting" className="space-y-3">
          <h2 id="waiting" className="panel">Waiting on you</h2>
          {offers.map((g) => {
            const from = people.get(g.a_id);
            return (
              <div key={g.id} className="card-game flex flex-wrap items-center gap-3 p-4">
                {from ? <FighterAvatar handle={from.handle} face={from.avatar_style} size={44} /> : null}
                <div className="min-w-0 flex-1">
                  <p className="game text-base">{name(from)} wants to settle it</p>
                  <p className="text-sm font-medium text-muted">Best of three. Games start one after another. The result goes in the Chronicle.</p>
                </div>
                <div className="flex gap-2">
                  <ActionForm action={respondGrudgeAction}><input type="hidden" name="grudge_id" value={g.id} /><input type="hidden" name="answer" value="yes" /><SubmitButton pending="…">Settle it</SubmitButton></ActionForm>
                  <ActionForm action={respondGrudgeAction}><input type="hidden" name="grudge_id" value={g.id} /><input type="hidden" name="answer" value="no" /><SubmitButton variant="quiet" pending="…">Not now</SubmitButton></ActionForm>
                </div>
              </div>
            );
          })}
          {mentorOffer ? (
            <div className="card-game flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="game text-base">{name(people.get(mentorOffer.mentor_id))} wants to vouch for you</p>
                <p className="text-sm font-medium text-muted">Accept, then win your first real fight against anyone but them. You both earn a scar.</p>
              </div>
              <div className="flex gap-2">
                <ActionForm action={respondMentorAction}><input type="hidden" name="answer" value="yes" /><SubmitButton pending="…">Accept</SubmitButton></ActionForm>
                <ActionForm action={respondMentorAction}><input type="hidden" name="answer" value="no" /><SubmitButton variant="quiet" pending="…">No thanks</SubmitButton></ActionForm>
              </div>
            </div>
          ) : null}
          {warList.map((w) => {
            const c = (chapters ?? []).find((x) => x.id === w.chapter_a);
            return (
              <div key={w.id} className="card-game flex flex-wrap items-center gap-3 p-4" style={{ background: "#ffe0e3" }}>
                <div className="min-w-0 flex-1">
                  <p className="game text-base">{c?.name ?? "A chapter"} declared war on your chapter</p>
                  <p className="text-sm font-medium">48 hours. Every real fight between the two chapters scores a point for the winner&apos;s side.</p>
                </div>
                <div className="flex gap-2">
                  <ActionForm action={respondWarAction}><input type="hidden" name="war_id" value={w.id} /><input type="hidden" name="answer" value="yes" /><SubmitButton pending="…">Accept</SubmitButton></ActionForm>
                  <ActionForm action={respondWarAction}><input type="hidden" name="war_id" value={w.id} /><input type="hidden" name="answer" value="no" /><SubmitButton variant="quiet" pending="…">Decline</SubmitButton></ActionForm>
                </div>
              </div>
            );
          })}
        </section>
      ) : null}

      <section aria-labelledby="all">
        <h2 id="all" className="panel">Everything</h2>
        {list.length ? (
          <ul className="card-game divide-y-2 divide-ink/10 overflow-hidden">
            {list.map((n) => {
              const body = (
                <div className="flex items-start gap-3 px-4 py-3">
                  <span aria-hidden className={`mt-1.5 size-2.5 shrink-0 rounded-full border-2 border-ink ${n.read_at ? "bg-card" : "bg-p2"}`} />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold leading-snug">{n.title}</p>
                    {n.body ? <p className="text-sm font-medium text-muted">{n.body}</p> : null}
                  </div>
                  <time dateTime={n.created_at} className="shrink-0 text-xs font-bold text-muted">{timeAgo(n.created_at)}</time>
                </div>
              );
              return <li key={n.id}>{n.link ? <Link href={n.link} className="block hover:bg-volt-soft">{body}</Link> : body}</li>;
            })}
          </ul>
        ) : (
          <p className="card-game p-5 font-medium">Nothing yet. Call someone out and this fills up fast.</p>
        )}
      </section>
    </div>
  );
}
