import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar, RankBadge } from "@/components/game-ui";
import { sparHouse } from "@/app/actions/daily";
import { requireFighter } from "@/lib/auth";
import { SKILL_INFO, loadout } from "@/lib/game/engine";
import { ownedSkills } from "@/lib/game/skills";
import { name } from "@/lib/format";
import type { Chapter, Fight, Profile } from "@/lib/types";

export const metadata: Metadata = { title: "The Basement" };

export default async function Gym() {
  const { supabase, profile: me } = await requireFighter();
  const [{ data: houseData }, { data: fightsData }, { data: chapter }] = await Promise.all([
    supabase.from("profiles").select("*").eq("is_house", true).eq("house_hidden", false).order("house_order", { ascending: true }),
    supabase.from("fights").select("*").eq("challenger_id", me.id).eq("mode", "house").limit(500),
    supabase.from("chapters").select("*").eq("slug", "the-basement").maybeSingle<Chapter>(),
  ]);
  const house = (houseData ?? []) as Profile[];
  const learned = new Set((await ownedSkills(me.id)).map((s) => s.skill as string));
  const fights = (fightsData ?? []) as Fight[];
  const dayAgo = Date.now() - 24 * 3_600_000;

  const stats = new Map(
    house.map((h) => {
      const vs = fights.filter((f) => f.opponent_id === h.id);
      const done = vs.filter((f) => f.status === "finished");
      return [
        h.id,
        {
          wins: done.filter((f) => f.winner_id === me.id).length,
          losses: done.filter((f) => f.winner_id === h.id).length,
          running: vs.some((f) => f.status === "active"),
          ratedToday: done.some((f) => f.rated && f.finished_at && new Date(f.finished_at).getTime() > dayAgo),
        },
      ];
    }),
  );
  const beaten = house.filter((h) => (stats.get(h.id)?.wins ?? 0) > 0).length;

  return (
    <div className="space-y-10">
      <header className="grid gap-6 lg:grid-cols-[1fr_22rem] lg:items-end">
        <div>
          <p className="chip mb-4 bg-volt px-3 py-1 text-sm">Open to everyone, any time</p>
          <h1 className="display-pop text-5xl sm:text-6xl">The Basement</h1>
          <p className="mt-4 max-w-xl text-lg font-medium">
            Eight house fighters, each with a habit you can learn to beat. They answer straight away, so a fight takes a few
            minutes. Your first fight against each one every 24 hours earns a little respect, and your first win against each one
            teaches you their skill.
          </p>
        </div>
        <div className="card-game p-4">
          <div className="flex items-baseline justify-between">
            <p className="game text-lg">Beaten</p>
            <p className="game text-2xl tabular-nums">{beaten} / {house.length}</p>
          </div>
          <div className="mt-2 flex gap-1">
            {house.map((h) => (
              <span
                key={h.id}
                title={name(h)}
                className={`h-3 flex-1 -skew-x-12 rounded-sm border-2 border-ink ${(stats.get(h.id)?.wins ?? 0) > 0 ? "bg-win" : "bg-card"}`}
              />
            ))}
          </div>
          <p className="mt-2 text-xs font-medium text-muted">Beat all eight to earn the House cleaner scar.</p>
        </div>
      </header>

      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {house.map((h) => {
          const s = stats.get(h.id)!;
          return (
            <li key={h.id} className="card-game flex flex-col overflow-hidden">
              <div className="flex items-center gap-3 border-b-[3px] border-ink bg-paper p-3">
                <FighterAvatar handle={h.handle} face={h.avatar_style} size={56} side="p2" />
                <div className="min-w-0">
                  <p className="game truncate text-lg leading-tight">{name(h)}</p>
                  <div className="mt-1 flex items-center gap-1.5">
                    <RankBadge respect={h.respect} size="sm" />
                    <span className="text-xs font-bold tabular-nums text-muted">{h.respect}</span>
                  </div>
                </div>
              </div>
              <div className="flex flex-1 flex-col gap-3 p-3">
                <p className="flex-1 text-sm font-medium">{h.house_tell}</p>
                {loadout(h.equipped_skills).map((sk) => (
                  <p key={sk} className="rounded-lg border-2 border-dashed border-bruise/60 bg-bruise-soft px-2 py-1.5 text-xs font-bold">
                    Teaches {SKILL_INFO[sk].label}: <span className="font-medium">{SKILL_INFO[sk].blurb}</span>
                    {learned.has(sk) ? <span className="ml-1 text-win">Learned</span> : null}
                  </p>
                ))}
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>
                    You: <span className="text-win">{s.wins}W</span> <span className="text-blood">{s.losses}L</span>
                  </span>
                  {s.wins > 0 ? <span className="chip bg-win py-0 text-white">Beaten</span> : null}
                </div>
                <ActionForm action={sparHouse}>
                  <input type="hidden" name="handle" value={h.handle} />
                  <SubmitButton className="w-full" variant={s.running ? "quiet" : "solid"} pending="Stepping in…">
                    {s.running ? "Resume fight" : "Spar"}
                  </SubmitButton>
                  {s.ratedToday && !s.running ? (
                    <p className="mt-2 text-center text-xs font-medium text-muted">Rated once today. More fights are unrated.</p>
                  ) : null}
                </ActionForm>
              </div>
            </li>
          );
        })}
      </ul>

      {chapter?.house_rules?.length ? (
        <section className="card-game-lg p-6" style={{ background: "#e9defd" }}>
          <h2 className="game text-xl">House rules</h2>
          <ul className="mt-3 space-y-2">
            {chapter.house_rules.map((r) => (
              <li key={r} className="flex items-start gap-3 font-bold">
                <span aria-hidden className="mt-1.5 inline-block size-3 shrink-0 rotate-45 rounded-[3px] border-[1.5px] border-ink bg-bruise" />
                {r}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
