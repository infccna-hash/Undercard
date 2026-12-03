import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { askToJoin, createChapter, joinChapter, withdrawAsk } from "@/app/actions/chapters";
import { requireFighter } from "@/lib/auth";

export const metadata: Metadata = { title: "Chapters" };

interface Standing { id: string; name: string; slug: string; motto: string | null; members: number }

export default async function Chapters() {
  const { supabase, profile: me } = await requireFighter();
  const { data: mine } = await supabase.from("chapter_members").select("chapters(slug)").eq("user_id", me.id).maybeSingle();
  const slug = (mine?.chapters as unknown as { slug: string } | null)?.slug;
  if (slug) redirect(`/chapters/${slug}`);

  const { data: chapters } = await supabase
    .from("chapter_standings")
    .select("id, name, slug, motto, members")
    .gt("members", 0)
    .order("members", { ascending: false })
    .limit(30);
  const { data: asksData } = await supabase.from("chapter_requests").select("id, chapter_id").eq("user_id", me.id).eq("status", "pending"); // RLS: your own
  const asked = new Map(((asksData ?? []) as { id: string; chapter_id: string }[]).map((r) => [r.chapter_id, r.id]));

  return (
    <div>
      <h1 className="display-pop text-5xl sm:text-6xl">Chapters</h1>
      <p className="mt-3 max-w-xl text-lg text-muted">
        A chapter is a small club with its own house rules. Ask to join one below and its leader decides, or skip the queue
        with an invite code from a member. You can only belong to one at a time.
      </p>

      <Link href="/gym" className="card-game mt-8 flex flex-wrap items-center justify-between gap-3 p-4 hover:-translate-y-0.5" style={{ background: "#e9defd" }}>
        <span>
          <span className="game block text-lg">No crew yet? Train in The Basement</span>
          <span className="text-sm font-medium">Eight house fighters, open to everyone, any time.</span>
        </span>
        <span className="btn px-4 py-2 text-sm">Go to the gym</span>
      </Link>

      <div className="mt-10 grid gap-12 md:grid-cols-2">
        <section aria-labelledby="join">
          <h2 id="join" className="panel">Join with a code</h2>
          <ActionForm action={joinChapter} className="mt-4 space-y-3">
            <label htmlFor="code" className="label">Invite code</label>
            <input id="code" name="code" required autoCapitalize="off" autoComplete="off" className="field font-semibold tracking-wider" />
            <SubmitButton pending="Checking…">Join chapter</SubmitButton>
          </ActionForm>
        </section>

        <section aria-labelledby="start">
          <h2 id="start" className="panel">Start your own</h2>
          <ActionForm action={createChapter} className="mt-4 space-y-3">
            <div>
              <label htmlFor="name" className="label">Name</label>
              <input id="name" name="name" required minLength={3} maxLength={40} className="field" />
            </div>
            <div>
              <label htmlFor="motto" className="label">Motto (optional)</label>
              <input id="motto" name="motto" maxLength={120} className="field" />
            </div>
            <SubmitButton pending="Starting…">Start chapter</SubmitButton>
          </ActionForm>
        </section>
      </div>

      <section aria-labelledby="existing" className="mt-14">
        <h2 id="existing" className="panel">Find a chapter</h2>
        <p className="mt-1 text-sm text-muted">Look at who&apos;s in them, then ask to join. You can have three requests open at once.</p>
        {chapters?.length ? (
          <ul className="space-y-3">
            {(chapters as Standing[]).map((c) => (
              <li key={c.id} className="card-game flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <Link href={`/chapters/${c.slug}`} className="game text-lg hover:text-p2">{c.name}</Link>
                  <span className="ml-2 text-sm font-semibold text-muted">{c.members} {c.members === 1 ? "member" : "members"}</span>
                  {c.motto ? <p className="text-sm text-muted">{c.motto}</p> : null}
                </div>
                {asked.has(c.id) ? (
                  <form action={withdrawAsk} className="flex items-center gap-3">
                    <input type="hidden" name="request_id" value={asked.get(c.id)} />
                    <span className="chip bg-volt-soft">Asked</span>
                    <button className="text-sm font-bold text-muted underline underline-offset-4">Withdraw</button>
                  </form>
                ) : (
                  <ActionForm action={askToJoin} className="flex w-full gap-2 sm:w-auto">
                    <input type="hidden" name="chapter_id" value={c.id} />
                    <label className="sr-only" htmlFor={`msg-${c.id}`}>A line to the leader (optional)</label>
                    <input id={`msg-${c.id}`} name="message" maxLength={140} placeholder="A line to the leader (optional)" className="field min-w-0 flex-1 py-1.5 text-sm sm:w-56" />
                    <SubmitButton className="shrink-0 px-3 py-1.5 text-sm" pending="…">Ask to join</SubmitButton>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-muted">None yet. Start the first one.</p>
        )}
      </section>
    </div>
  );
}
