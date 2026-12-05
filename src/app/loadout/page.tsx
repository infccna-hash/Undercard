import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar } from "@/components/game-ui";
import { OfferForm, type Option } from "@/components/street-ui";
import { equip } from "@/app/actions/street";
import { requireFighter } from "@/lib/auth";
import { GEAR_INFO, MAX_EQUIPPED, SKILLS, SKILL_INFO, loadout } from "@/lib/game/engine";
import { coolingDown, ownedGear, ownedSkills } from "@/lib/game/skills";
import { myFiles } from "@/lib/game/intel";
import { name, timeAgo } from "@/lib/format";
import { profilesById } from "@/lib/queries";

export const metadata: Metadata = { title: "Loadout" };

export default async function LoadoutPage() {
  const { supabase, profile: me } = await requireFighter();
  const [owned, gear, files, { data: houseData }] = await Promise.all([
    ownedSkills(me.id),
    ownedGear(me.id),
    myFiles(me.id),
    supabase.from("profiles").select("*").eq("is_house", true).eq("house_hidden", false),
  ]);
  const ownedMap = new Map(owned.map((s) => [s.skill, s]));
  const equipped = new Set<string>(loadout(me.equipped_skills));
  const houseByHandle = new Map((houseData ?? []).map((p) => [p.handle as string, p]));
  const people = await profilesById(supabase, [...owned.map((s) => s.taught_by ?? ""), ...files.map((f) => f.targetId)]);

  const teachable = owned.filter((s) => !coolingDown(s));
  const wantOptions: Option[] = [
    ...SKILLS.filter((s) => !ownedMap.has(s)).map((s) => ({ value: `skill:${s}`, label: `Their lesson in ${SKILL_INFO[s].label}` })),
    ...files.map((f) => ({ value: `intel:${f.targetId}`, label: `Their file on ${name(people.get(f.targetId))}` })),
  ];

  return (
    <div className="space-y-12">
      <header>
        <h1 className="display-pop text-5xl sm:text-6xl">Loadout</h1>
        <p className="mt-4 max-w-2xl text-lg font-medium">
          Skills are small edges you carry into every fight. Equip {MAX_EQUIPPED}. Learn them by beating house fighters in The
          Basement, or from another fighter who teaches you.
        </p>
      </header>

      <ActionForm action={equip} className="space-y-5">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {SKILLS.map((s) => {
            const mine = ownedMap.get(s);
            const teacher = houseByHandle.get(SKILL_INFO[s].teacher);
            const cooling = mine ? coolingDown(mine) : false;
            return (
              <li key={s}>
                <label
                  className={`card-game flex h-full cursor-pointer flex-col gap-2 p-4 has-[:checked]:bg-bruise-soft has-[:disabled]:cursor-not-allowed ${mine ? "" : "border-dashed opacity-70"}`}
                  style={!mine ? { boxShadow: "none" } : undefined}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="game text-lg leading-tight">{SKILL_INFO[s].label}</span>
                    <input
                      type="checkbox"
                      name="skill"
                      value={s}
                      defaultChecked={equipped.has(s)}
                      disabled={!mine}
                      className="mt-1 size-5 accent-bruise"
                      aria-label={`Equip ${SKILL_INFO[s].label}`}
                    />
                  </span>
                  <span className="flex-1 text-sm font-medium">{SKILL_INFO[s].blurb}</span>
                  {mine ? (
                    <span className="text-xs font-bold text-muted">
                      {mine.source === "taught" ? `Taught by ${name(people.get(mine.taught_by ?? ""))}` : `Learned from ${teacher?.display_name ?? "the house"}`}
                      {cooling ? <span className="mt-1 block text-p2">Benched after a lesson until {new Date(mine.cooldown_until!).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</span> : null}
                    </span>
                  ) : (
                    <span className="flex items-center gap-2 text-xs font-bold">
                      {teacher ? <FighterAvatar handle={teacher.handle} face={teacher.avatar_style} size={24} /> : null}
                      Beat {teacher?.display_name ?? "a house fighter"} to learn it
                    </span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
        {gear.length ? (
          <div>
            <h2 className="panel">Weapons and dirty tricks</h2>
            <p className="mb-4 max-w-2xl font-medium">Gear takes a slot like a skill does. Each piece unlocks one move.</p>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {gear.map((g) => (
                <li key={g.gear}>
                  <label className="card-game flex h-full cursor-pointer flex-col gap-2 p-4 has-[:checked]:bg-bruise-soft">
                    <span className="flex items-start justify-between gap-2">
                      <span className="game text-lg leading-tight">{GEAR_INFO[g.gear].label}</span>
                      <input
                        type="checkbox"
                        name="skill"
                        value={g.gear}
                        defaultChecked={equipped.has(g.gear)}
                        className="mt-1 size-5 accent-bruise"
                        aria-label={`Carry the ${GEAR_INFO[g.gear].label.toLowerCase()}`}
                      />
                    </span>
                    <span className="flex-1 text-sm font-medium">{GEAR_INFO[g.gear].blurb}</span>
                    <span className="text-xs font-bold text-muted">Yours since {timeAgo(g.acquired_at)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton pending="Saving…">Save loadout</SubmitButton>
          <span className="text-sm font-medium text-muted">Pick up to {MAX_EQUIPPED}, skills and gear together. It applies from your next fight.</span>
          <Link href="/gym" className="btn-link ml-auto">Go learn in The Basement</Link>
        </div>
      </ActionForm>

      <section aria-labelledby="teach" className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <div>
          <h2 id="teach" className="panel">Teach a skill</h2>
          <p className="max-w-xl font-medium">
            Your student keeps the skill for good. Your own copy is benched for 24 hours, so you can&apos;t fight with it or teach it
            again until then. Teach for free, or ask for something back.
          </p>
          {owned.length ? (
            <ul className="mt-4 flex flex-wrap gap-2">
              {owned.map((s) => (
                <li key={s.skill} className="chip px-3 py-1 text-sm">
                  {SKILL_INFO[s.skill].label}
                  <span className="font-medium text-muted">
                    {coolingDown(s) ? " (benched)" : ` since ${timeAgo(s.acquired_at)}`}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="card-game h-fit overflow-hidden">
          <h3 className="game border-b-[3px] border-ink bg-bruise px-4 py-2.5 text-lg text-white">Give a lesson</h3>
          <div className="p-4">
            {teachable.length ? (
              <OfferForm
                giveOptions={teachable.map((s) => ({ value: `skill:${s.skill}`, label: SKILL_INFO[s.skill].label }))}
                wantOptions={wantOptions}
                submitLabel="Offer the lesson"
              />
            ) : (
              <p className="text-sm font-medium text-muted">
                {owned.length ? "Every skill you know is benched right now." : "You don't know any skills yet. Beat a house fighter first."}
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
