import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar } from "@/components/game-ui";
import { LocalTime } from "@/components/local-time";
import { sparHouse } from "@/app/actions/daily";
import { requireFighter } from "@/lib/auth";
import { hourWindow } from "@/lib/cult";
import { name } from "@/lib/format";
import { profilesById } from "@/lib/queries";
import type { Fight, Profile } from "@/lib/types";

export const metadata: Metadata = { title: "The Hour", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * Not linked from anywhere except one page of the Unwritten. Fighters who
 * haven't found that page get a plain 404, so the door stays a rumour.
 */
export default async function TheHour() {
  const { supabase, profile: me } = await requireFighter();
  const { data: knows } = await supabase.from("lore_unlocks").select("page").eq("user_id", me.id).in("page", ["the_clock", "the_hour", "the_keeper"]);
  if (!knows?.length) notFound();

  const w = hourWindow();
  const { data: keeperData } = await supabase.from("profiles").select("*").eq("handle", "the_keeper").maybeSingle<Profile>();

  if (!w.open || !keeperData) {
    return (
      <div className="mx-auto max-w-xl py-10 text-center">
        <div className="mx-auto flex h-64 w-44 items-end justify-center rounded-t-[5rem] border-[3px] border-ink bg-card p-4" style={{ boxShadow: "6px 6px 0 #000" }}>
          <span aria-hidden className="mb-24 size-3 rounded-full border-2 border-ink bg-volt" />
        </div>
        <h1 className="display-pop mt-8 text-4xl sm:text-5xl">Not tonight</h1>
        <p className="mt-4 text-lg font-medium">The door opens on the last Friday of the month, for three hours.</p>
        <p className="mt-2 text-lg font-bold">
          Next time: <LocalTime iso={w.start.toISOString()} />
        </p>
        <p className="mt-6 text-sm font-medium text-muted">Tell whoever you want. Most of them won&apos;t believe you.</p>
      </div>
    );
  }

  const keeper = keeperData;
  const { data: tonightData } = await supabase
    .from("fights")
    .select("*")
    .eq("opponent_id", keeper.id)
    .gte("created_at", w.start.toISOString())
    .order("created_at", { ascending: false })
    .limit(30);
  const tonight = (tonightData ?? []) as Fight[];
  const people = await profilesById(supabase, tonight.map((f) => f.challenger_id));
  const beatHim = tonight.filter((f) => f.winner_id === f.challenger_id);

  return (
    <div className="space-y-8">
      <section className="card-game-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-[3px] border-ink bg-ink px-5 py-3 text-paper">
          <p className="game text-lg text-volt">The Hour is open</p>
          <p className="text-sm font-bold">Closes at <LocalTime iso={w.end.toISOString()} withDay={false} /></p>
        </div>
        <div className="grid gap-6 p-5 sm:grid-cols-[auto_1fr] sm:items-center sm:p-8">
          <FighterAvatar handle={keeper.handle} face={keeper.avatar_style} size={128} side="p2" />
          <div>
            <h1 className="display-pop text-5xl sm:text-6xl">{name(keeper)}</h1>
            <p className="mt-3 max-w-xl text-lg font-medium">{keeper.house_tell}</p>
            <p className="mt-2 text-sm font-bold text-muted">Ring general and iron guard. Win or lose, everyone who fights tonight gets a page.</p>
            <ActionForm action={sparHouse} className="mt-5 max-w-xs">
              <input type="hidden" name="handle" value={keeper.handle} />
              <SubmitButton className="w-full py-3 text-lg" pending="Going down…">Step in</SubmitButton>
            </ActionForm>
          </div>
        </div>
      </section>

      <section aria-labelledby="tonight">
        <h2 id="tonight" className="panel">Tonight</h2>
        {tonight.length ? (
          <>
            <p className="mb-3 font-bold">{tonight.length} {tonight.length === 1 ? "fight" : "fights"} so far, {beatHim.length} beat him.</p>
            <ul className="flex flex-wrap gap-2">
              {tonight.map((f) => {
                const p = people.get(f.challenger_id);
                const won = f.winner_id === f.challenger_id;
                return (
                  <li key={f.id}>
                    <Link href={`/fights/${f.id}`} className={`chip ${won ? "bg-win text-white" : f.status === "active" ? "bg-volt-soft" : ""}`}>
                      {name(p)} {f.status === "active" ? "is fighting" : won ? "won" : "lost"}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className="font-medium">Nobody has stepped in yet.</p>
        )}
      </section>
    </div>
  );
}
