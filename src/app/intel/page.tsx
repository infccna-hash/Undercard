import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar } from "@/components/game-ui";
import { OfferForm, QualityPips, RumourRow, Tells, VerifiedStamp, type Option } from "@/components/street-ui";
import { respond, spread, withdraw } from "@/app/actions/street";
import { requireFighter } from "@/lib/auth";
import { MOVES, MOVE_INFO, SKILLS, SKILL_INFO } from "@/lib/game/engine";
import { myFiles, receivedFiles } from "@/lib/game/intel";
import { rumourText, tipsterRecords, visibleRumours } from "@/lib/game/rumours";
import { ownedSkills } from "@/lib/game/skills";
import type { Offer } from "@/lib/game/offers";
import { name, timeAgo } from "@/lib/format";
import { profilesById } from "@/lib/queries";
import type { Profile } from "@/lib/types";

export const metadata: Metadata = { title: "Intel" };

function describeSide(kind: string | null, target: string | null, skill: string | null, people: Map<string, Profile>) {
  if (kind === "intel") return `their file on ${name(people.get(target ?? ""))}`;
  if (kind === "skill") return `a lesson in ${SKILL_INFO[skill as keyof typeof SKILL_INFO]?.label ?? skill}`;
  return "nothing";
}

export default async function IntelPage() {
  const { supabase, profile: me } = await requireFighter();

  const [files, received, rumours, owned, offersRes, membership] = await Promise.all([
    myFiles(me.id),
    receivedFiles(me.id),
    visibleRumours(me.id),
    ownedSkills(me.id),
    supabase.from("offers").select("*").or(`from_id.eq.${me.id},to_id.eq.${me.id}`).order("created_at", { ascending: false }).limit(40),
    supabase.from("chapter_members").select("chapter_id").eq("user_id", me.id).maybeSingle(),
  ]);
  const offers = (offersRes.data ?? []) as Offer[];
  const incoming = offers.filter((o) => o.to_id === me.id && o.status === "pending");
  const outgoing = offers.filter((o) => o.from_id === me.id && o.status === "pending");

  const records = await tipsterRecords(rumours.map((r) => r.author_id));
  const people = await profilesById(supabase, [
    ...files.map((f) => f.targetId),
    ...received.flatMap((r) => [r.targetId, r.fromId]),
    ...rumours.flatMap((r) => [r.author_id, r.subject_id, r.to_id ?? ""]),
    ...offers.flatMap((o) => [o.from_id, o.to_id, o.give_target ?? "", o.want_target ?? ""]),
  ]);

  // What you can ask for in return: lessons you don't have, or files on fighters you have no file on.
  const ownedSet = new Set(owned.map((s) => s.skill));
  const lessonOptions: Option[] = SKILLS.filter((s) => !ownedSet.has(s)).map((s) => ({ value: `skill:${s}`, label: `A lesson in ${SKILL_INFO[s].label}` }));
  const { data: others } = await supabase.from("profiles").select("id, handle, display_name").eq("is_house", false).neq("id", me.id).order("respect", { ascending: false }).limit(40);
  const known = new Set(files.map((f) => f.targetId));
  const fileOptions: Option[] = ((others ?? []) as Profile[])
    .filter((p) => !known.has(p.id))
    .map((p) => ({ value: `intel:${p.id}`, label: `Their file on ${name(p)}` }));
  const wantOptions = [...lessonOptions, ...fileOptions];

  const freshReceived = received.filter((r) => r.fresh);
  const staleReceived = received.filter((r) => !r.fresh);

  return (
    <div className="space-y-12">
      <header>
        <h1 className="display-pop text-5xl sm:text-6xl">Intel</h1>
        <p className="mt-4 max-w-2xl text-lg font-medium">
          Everyone you fight leaves a file: how they open, what they throw after you hit them. Pass files on, trade them for
          lessons, and spread the word. Files are verified by the game. Rumours aren&apos;t.
        </p>
      </header>

      {incoming.length || outgoing.length ? (
        <section aria-labelledby="deals">
          <h2 id="deals" className="panel">Deals on the table</h2>
          <ul className="space-y-3">
            {incoming.map((o) => {
              const from = people.get(o.from_id);
              return (
                <li key={o.id} className="card-game flex flex-wrap items-center gap-3 p-3" style={{ background: "#d6ebff" }}>
                  {from ? <FighterAvatar handle={from.handle} face={from.avatar_style} size={44} side="p1" /> : null}
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">
                      {name(from)} offers {describeSide(o.give_kind, o.give_target, o.give_skill, people)}
                      {o.want_kind ? <> for {describeSide(o.want_kind, o.want_target, o.want_skill, people).replace("their", "your")}</> : null}
                    </p>
                    {o.note ? <p className="text-sm font-medium text-muted">&ldquo;{o.note}&rdquo;</p> : null}
                  </div>
                  <div className="flex gap-2">
                    <ActionForm action={respond}>
                      <input type="hidden" name="offer_id" value={o.id} />
                      <input type="hidden" name="answer" value="accept" />
                      <SubmitButton pending="…" className="px-3 py-1.5 text-sm">Deal</SubmitButton>
                    </ActionForm>
                    <ActionForm action={respond}>
                      <input type="hidden" name="offer_id" value={o.id} />
                      <input type="hidden" name="answer" value="decline" />
                      <SubmitButton variant="quiet" pending="…" className="px-3 py-1.5 text-sm">No deal</SubmitButton>
                    </ActionForm>
                  </div>
                </li>
              );
            })}
            {outgoing.map((o) => (
              <li key={o.id} className="card-game flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1 font-medium">
                  You offered {name(people.get(o.to_id))} {describeSide(o.give_kind, o.give_target, o.give_skill, people).replace("their", "your")} for{" "}
                  {describeSide(o.want_kind, o.want_target, o.want_skill, people)}
                  <span className="text-muted">, {timeAgo(o.created_at)}</span>
                </div>
                <ActionForm action={withdraw}>
                  <input type="hidden" name="offer_id" value={o.id} />
                  <SubmitButton variant="quiet" pending="…" className="px-3 py-1.5 text-sm">Withdraw</SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="files">
        <h2 id="files" className="panel">Your files</h2>
        {files.length ? (
          <ul className="grid gap-5 md:grid-cols-2">
            {files.map((f) => {
              const t = people.get(f.targetId);
              return (
                <li key={f.targetId} className="card-game overflow-hidden">
                  <div className="flex items-center gap-3 border-b-[3px] border-ink bg-paper p-3">
                    {t ? <FighterAvatar handle={t.handle} face={t.avatar_style} size={48} side="p2" /> : null}
                    <div className="min-w-0 flex-1">
                      <Link href={`/fighters/${t?.handle}`} className="game block truncate text-lg hover:text-p2">{name(t)}</Link>
                      <p className="text-xs font-bold text-muted">
                        {f.fights} {f.fights === 1 ? "fight" : "fights"}, last seen {timeAgo(f.observedUntil)}
                      </p>
                    </div>
                    <QualityPips quality={f.quality} samples={f.samples} />
                  </div>
                  <div className="space-y-4 p-4">
                    <Tells tells={f.tells} />
                    <details className="rounded-xl border-2 border-dashed border-ink/30 p-3">
                      <summary className="cursor-pointer font-bold">Pass it on</summary>
                      <div className="mt-3">
                        <OfferForm give={{ value: `intel:${f.targetId}`, label: "" }} wantOptions={wantOptions} submitLabel="Hand it over" compact />
                      </div>
                    </details>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="card-game p-4 font-medium text-muted">
            No fresh files. Fight someone and you&apos;ll have one on them for 14 days. Fights against your ghost count too.
          </p>
        )}
      </section>

      <section aria-labelledby="given">
        <h2 id="given" className="panel">Files passed to you</h2>
        {received.length ? (
          <ul className="grid gap-5 md:grid-cols-2">
            {[...freshReceived, ...staleReceived].map((r) => {
              const t = people.get(r.targetId);
              const from = people.get(r.fromId);
              return (
                <li key={r.id} className={`card-game overflow-hidden ${r.fresh ? "" : "opacity-60"}`}>
                  <div className="flex items-center gap-3 border-b-[3px] border-ink bg-paper p-3">
                    {t ? <FighterAvatar handle={t.handle} face={t.avatar_style} size={48} side="p2" /> : null}
                    <div className="min-w-0 flex-1">
                      <p className="game truncate text-lg">{name(t)}</p>
                      <p className="text-xs font-bold text-muted">From {name(from)}, {timeAgo(r.sharedAt)}</p>
                    </div>
                    {r.fresh ? <VerifiedStamp /> : <span className="chip">Stale</span>}
                  </div>
                  <div className="space-y-2 p-4">
                    <QualityPips quality={r.quality} samples={r.samples} />
                    <Tells tells={r.tells} />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="card-game p-4 font-medium text-muted">Nobody has passed you a file yet. Offer one of yours in a trade.</p>
        )}
      </section>

      <div className="grid gap-10 lg:grid-cols-[1fr_22rem]">
        <section aria-labelledby="word">
          <h2 id="word" className="panel">Word on the street</h2>
          {rumours.length ? (
            <ul className="space-y-3">
              {rumours.map((r) => {
                const subject = people.get(r.subject_id);
                const audience = r.chapter_id ? "the chapter" : r.to_id === me.id ? "you" : name(people.get(r.to_id ?? ""));
                return (
                  <RumourRow
                    key={r.id}
                    text={rumourText(r, name(subject))}
                    author={people.get(r.author_id)}
                    verdict={r.verdict}
                    createdAt={r.created_at}
                    record={records.get(r.author_id)}
                    isMine={r.author_id === me.id}
                    audience={audience}
                  />
                );
              })}
            </ul>
          ) : (
            <p className="card-game p-4 font-medium text-muted">It&apos;s quiet. Start some talk.</p>
          )}
        </section>

        <section aria-labelledby="spread" className="card-game h-fit overflow-hidden">
          <h2 id="spread" className="game border-b-[3px] border-ink bg-ink px-4 py-2.5 text-lg text-paper">Spread a rumour</h2>
          <ActionForm action={spread} className="space-y-3 p-4">
            <label className="block">
              <span className="label">About</span>
              <input name="subject" required placeholder="@handle" autoCapitalize="off" className="field" />
            </label>
            <label className="block">
              <span className="label">The claim</span>
              <select name="claim" className="field" defaultValue="opens_with">
                <option value="opens_with">They open with…</option>
                <option value="answers_with">They answer a … with…</option>
                <option value="loves">They throw … whenever they can</option>
                <option value="folds_to">They fold to…</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="label">Move</span>
                <select name="move" className="field">
                  {MOVES.map((m) => <option key={m} value={m}>{MOVE_INFO[m].label}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="label">After (answers only)</span>
                <select name="after_move" className="field" defaultValue="">
                  <option value="">–</option>
                  {MOVES.map((m) => <option key={m} value={m}>{MOVE_INFO[m].label}</option>)}
                </select>
              </label>
            </div>
            <fieldset className="space-y-2">
              <legend className="label">Tell</legend>
              {membership.data ? (
                <label className="flex items-center gap-2 font-medium">
                  <input type="radio" name="audience" value="chapter" defaultChecked className="size-4 accent-p2" /> My whole chapter
                </label>
              ) : null}
              <label className="flex items-center gap-2 font-medium">
                <input type="radio" name="audience" value="whisper" defaultChecked={!membership.data} className="size-4 accent-p2" /> Whisper to
                <input name="whisper_to" placeholder="@handle" autoCapitalize="off" className="field py-1.5" />
              </label>
            </fieldset>
            <SubmitButton pending="Spreading…" className="w-full">Spread it</SubmitButton>
            <p className="text-xs font-medium text-muted">
              True or a bluff, it&apos;s your call. After 72 hours it&apos;s checked against how they really fight, and your tip
              record shows it. The fighter only learns that people are talking.
            </p>
          </ActionForm>
        </section>
      </div>
    </div>
  );
}
