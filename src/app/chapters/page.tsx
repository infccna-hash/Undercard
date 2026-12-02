import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { createChapter, joinChapter } from "@/app/actions/chapters";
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

  return (
    <div>
      <h1 className="display-pop text-5xl sm:text-6xl">Chapters</h1>
      <p className="mt-3 max-w-xl text-lg text-muted">
        A chapter is a small club with its own house rules. You can only get in with an invite code from a member, and you can
        only belong to one at a time.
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
        <h2 id="existing" className="panel">Chapters that exist</h2>
        <p className="mt-1 text-sm text-muted">You can see who&apos;s in them. You still need a code to get in.</p>
        {chapters?.length ? (
          <ul className="space-y-3">
            {(chapters as Standing[]).map((c) => (
              <li key={c.id} className="card-game px-4 py-3">
                <Link href={`/chapters/${c.slug}`} className="font-semibold hover:text-p2">{c.name}</Link>
                <span className="ml-2 text-sm text-muted">{c.members} {c.members === 1 ? "member" : "members"}</span>
                {c.motto ? <p className="text-sm text-muted">{c.motto}</p> : null}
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
