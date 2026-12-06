import Link from "next/link";
import type { Metadata } from "next";
import { requireFighter } from "@/lib/auth";
import { profilesById } from "@/lib/queries";
import { name, timeAgo } from "@/lib/format";
import { FighterAvatar } from "@/components/game-ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { contractAction, postContractAction } from "@/app/actions/contracts";
import { CONTRACT_KINDS, contractRecord, eligible, expireOverdue, priceLabel, progressOf, type Contract } from "@/lib/game/contracts";
import { myFiles } from "@/lib/game/intel";
import { coolingDown, ownedSkills } from "@/lib/game/skills";
import { SKILL_INFO, isSkill } from "@/lib/game/engine";

export const metadata: Metadata = { title: "Contracts" };

/**
 * The job board. Fighters hire each other for work the game can check, at a
 * fixed price paid in a file or a lesson. Never for a result: nobody pays for
 * a win, a loss, or anyone's respect.
 */
export default async function Contracts() {
  const { supabase, profile: me } = await requireFighter();
  await expireOverdue();
  const blocked = eligible(me);
  const [{ data: openRows }, { data: mineRows }, files, skills, record] = await Promise.all([
    supabase.from("contracts").select("*").eq("status", "open").order("created_at", { ascending: false }).limit(30),
    supabase.from("contracts").select("*").or(`client_id.eq.${me.id},hand_id.eq.${me.id}`).order("created_at", { ascending: false }).limit(20),
    myFiles(me.id),
    ownedSkills(me.id),
    contractRecord(me.id),
  ]);
  const open = ((openRows ?? []) as Contract[]).filter((c) => c.client_id !== me.id && (!c.named_hand_id || c.named_hand_id === me.id));
  const mine = (mineRows ?? []) as Contract[];
  const progress = new Map(await Promise.all(mine.filter((c) => c.status === "taken").map(async (c) => [c.id, await progressOf(c)] as const)));
  const people = await profilesById(supabase, [
    ...[...open, ...mine].flatMap((c) => [c.client_id, c.hand_id ?? "", c.named_hand_id ?? "", c.price_target ?? ""]),
    ...files.map((f) => f.targetId),
  ]);
  const teachable = skills.filter((s) => !coolingDown(s) && isSkill(s.skill));

  return (
    <div className="space-y-10">
      <header>
        <h1 className="display-pop text-5xl sm:text-6xl">Contracts</h1>
        <p className="mt-3 max-w-2xl font-medium text-muted">
          Hire a fighter for a job the game can check, and pay a fixed price in an intel file or a lesson when it&apos;s done. Sparring pays for fights
          played, win or lose. Nobody here pays for a result.
        </p>
        <p className="mt-2 text-sm font-bold">
          Your record: {record.done} {record.done === 1 ? "job" : "jobs"} done · {record.paid} paid as a client
          {record.unpaid ? <span className="text-p2"> · {record.unpaid} unpaid</span> : null}
        </p>
      </header>

      {blocked ? <p className="card-game p-4 font-bold">{blocked}</p> : null}

      <section aria-labelledby="board">
        <h2 id="board" className="panel">On the board <span className="rounded-md bg-line px-1.5 text-sm">{open.length}</span></h2>
        {open.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {open.map((c) => (
              <ContractCard key={c.id} c={c} people={people}>
                {!blocked ? (
                  <ActionForm action={contractAction}>
                    <input type="hidden" name="contract_id" value={c.id} />
                    <input type="hidden" name="what" value="take" />
                    <SubmitButton pending="…" className="px-4 py-2 text-sm">Take the job</SubmitButton>
                  </ActionForm>
                ) : null}
              </ContractCard>
            ))}
          </ul>
        ) : (
          <p className="card-game p-4 font-medium text-muted">No open jobs right now.</p>
        )}
      </section>

      <section aria-labelledby="mine">
        <h2 id="mine" className="panel">Yours</h2>
        {mine.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {mine.map((c) => (
              <ContractCard key={c.id} c={c} people={people} status>
                {c.status === "taken" && c.hand_id === me.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="chip text-xs">{progress.get(c.id) ?? 0} of {c.count} done</span>
                    <ActionForm action={contractAction}>
                      <input type="hidden" name="contract_id" value={c.id} />
                      <input type="hidden" name="what" value="deliver" />
                      <SubmitButton pending="Checking…" className="px-4 py-2 text-sm">Deliver</SubmitButton>
                    </ActionForm>
                  </div>
                ) : c.status === "taken" ? (
                  <span className="chip text-xs">{progress.get(c.id) ?? 0} of {c.count} done</span>
                ) : c.status === "open" && c.client_id === me.id ? (
                  <ActionForm action={contractAction}>
                    <input type="hidden" name="contract_id" value={c.id} />
                    <input type="hidden" name="what" value="cancel" />
                    <SubmitButton variant="quiet" pending="…" className="px-4 py-2 text-sm">Call it off</SubmitButton>
                  </ActionForm>
                ) : null}
              </ContractCard>
            ))}
          </ul>
        ) : (
          <p className="card-game p-4 font-medium text-muted">No contracts yet.</p>
        )}
      </section>

      {!blocked ? (
        <section aria-labelledby="post">
          <h2 id="post" className="panel">Post a job</h2>
          {files.length || teachable.length ? (
            <ActionForm action={postContractAction} className="card-game grid gap-4 p-4 sm:grid-cols-2">
              <div>
                <label htmlFor="kind" className="label">The job</label>
                <select id="kind" name="kind" className="field w-full">
                  {Object.entries(CONTRACT_KINDS).map(([k, v]) => <option key={k} value={k}>{v.title}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="count" className="label">How many</label>
                  <input id="count" name="count" type="number" min={1} max={5} defaultValue={3} className="field w-full" />
                </div>
                <div>
                  <label htmlFor="days" className="label">Days to do it</label>
                  <input id="days" name="days" type="number" min={1} max={7} defaultValue={3} className="field w-full" />
                </div>
              </div>
              <div>
                <label htmlFor="price" className="label">You pay</label>
                <select id="price" name="price" className="field w-full" required>
                  {files.map((f) => <option key={f.targetId} value={`intel:${f.targetId}`}>Intel file on {name(people.get(f.targetId))}</option>)}
                  {teachable.map((s) => <option key={s.skill} value={`skill:${s.skill}`}>A lesson in {isSkill(s.skill) ? SKILL_INFO[s.skill].label : s.skill}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="hand" className="label">For one fighter only (optional)</label>
                <input id="hand" name="hand" placeholder="@handle" className="field w-full" autoCapitalize="off" />
              </div>
              <p className="text-xs font-medium text-muted sm:col-span-2">
                The price is checked now and again when it&apos;s paid. If you can&apos;t pay then (the file went stale, the lesson is cooling down), it goes on your record as unpaid.
              </p>
              <SubmitButton pending="Posting…" className="sm:col-span-2">Post it</SubmitButton>
            </ActionForm>
          ) : (
            <p className="card-game p-4 font-medium text-muted">
              You need something to pay with: a fresh intel file (<Link href="/intel" className="btn-link text-ink">Intel</Link>) or a skill you can teach.
            </p>
          )}
        </section>
      ) : null}
    </div>
  );
}

function ContractCard({ c, people, status, children }: { c: Contract; people: Map<string, import("@/lib/types").Profile>; status?: boolean; children?: React.ReactNode }) {
  const client = people.get(c.client_id);
  const hand = c.hand_id ? people.get(c.hand_id) : c.named_hand_id ? people.get(c.named_hand_id) : null;
  return (
    <li className="card-game space-y-2 p-3">
      <div className="flex items-center gap-2">
        <FighterAvatar handle={client?.handle ?? "?"} face={client?.avatar_style} size={30} />
        <span className="min-w-0 flex-1 truncate font-bold">{name(client)}</span>
        {status ? <span className="chip text-xs capitalize">{c.status}</span> : <span className="text-xs font-bold text-muted">{timeAgo(c.created_at)}</span>}
      </div>
      <p className="game text-base leading-tight">{CONTRACT_KINDS[c.kind].title}</p>
      <p className="text-sm font-medium">{CONTRACT_KINDS[c.kind].task(c.count)}</p>
      <p className="text-sm font-medium">
        Pays <span className="font-bold">{priceLabel(c, people)}</span> · {c.days} {c.days === 1 ? "day" : "days"} once taken
        {hand ? <> · {c.hand_id ? "taken by" : "for"} <span className="font-bold">{name(hand)}</span></> : null}
      </p>
      {children}
    </li>
  );
}
