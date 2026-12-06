import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";
import { SKILL_INFO, isSkill } from "./engine";
import { canGive, deliver, type Side } from "./offers";
import { notify } from "@/lib/notify/notify";
import { name } from "@/lib/format";

/**
 * Contracts, phase 1: jobs between fighters, paid in a file or a lesson.
 *
 * Every kind of job is one the game can check by itself, and none of them
 * depends on a result: sparring pays for fights played, win or lose. Only the
 * client pays, and the price is fixed before the work starts (hire for work,
 * not a bet). The hand puts nothing in.
 */

export const CONTRACT_KINDS = {
  sparring: { title: "Sparring", task: (n: number) => `Play ${n} real ${n === 1 ? "fight" : "fights"} against the client. Any result counts.` },
  ghost_work: { title: "Ghost work", task: (n: number) => `Fight the client's ghost ${n} ${n === 1 ? "time" : "times"} so it learns more. Any result counts.` },
  study: { title: "Study my turns", task: (n: number) => `Answer ${n} of the client's marks on the Stairwell.` },
} as const;
export type ContractKind = keyof typeof CONTRACT_KINDS;
export const isContractKind = (v: unknown): v is ContractKind => typeof v === "string" && v in CONTRACT_KINDS;

/** Who can post or take a contract: 5 real fights and a week in the club. */
export const CONTRACT_MIN_FIGHTS = 5;
export const CONTRACT_MIN_DAYS = 7;
export const OPEN_CONTRACTS_PER_CLIENT = 3;

export interface Contract {
  id: string;
  client_id: string;
  named_hand_id: string | null;
  hand_id: string | null;
  kind: ContractKind;
  count: number;
  price_kind: "intel" | "skill";
  price_target: string | null;
  price_skill: string | null;
  days: number;
  status: "open" | "taken" | "paid" | "cancelled" | "expired" | "failed";
  taken_at: string | null;
  due_at: string | null;
  settled_at: string | null;
  created_at: string;
}

type Result = { ok: true; id?: string } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });

export function eligible(p: Pick<Profile, "wins" | "losses" | "draws" | "created_at" | "is_house">, now = Date.now()) {
  if (p.is_house) return "House fighters don't take contracts.";
  if (p.wins + p.losses + p.draws < CONTRACT_MIN_FIGHTS) return `Contracts open after ${CONTRACT_MIN_FIGHTS} real fights.`;
  if (now - Date.parse(p.created_at) < CONTRACT_MIN_DAYS * 86_400_000) return `Contracts open after your first ${CONTRACT_MIN_DAYS} days in the club.`;
  return null;
}

export const priceOf = (c: Pick<Contract, "price_kind" | "price_target" | "price_skill">): Side =>
  c.price_kind === "intel" ? { kind: "intel", target: c.price_target! } : { kind: "skill", skill: c.price_skill! };

export function priceLabel(c: Pick<Contract, "price_kind" | "price_target" | "price_skill">, people: Map<string, Profile>) {
  if (c.price_kind === "skill") return isSkill(c.price_skill) ? `a lesson in ${SKILL_INFO[c.price_skill].label}` : "a lesson";
  return `the intel file on ${name(people.get(c.price_target ?? ""))}`;
}

async function log(contractId: string, actorId: string | null, kind: string, detail?: string) {
  await createAdminClient().from("contract_events").insert({ contract_id: contractId, actor_id: actorId, kind, detail: detail?.slice(0, 300) ?? null });
}

export async function postContract(
  client: Profile,
  input: { kind: string; count: number; days: number; price: Side; namedHandle?: string | null },
): Promise<Result> {
  const why = eligible(client);
  if (why) return fail(why);
  if (!isContractKind(input.kind)) return fail("Pick the kind of job.");
  if (!Number.isInteger(input.count) || input.count < 1 || input.count > 5) return fail("Between 1 and 5.");
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > 7) return fail("Give them 1 to 7 days.");
  const db = createAdminClient();

  let namedId: string | null = null;
  if (input.namedHandle?.trim()) {
    const h = input.namedHandle.trim().toLowerCase().replace(/^@/, "");
    const { data: hand } = await db.from("profiles").select("*").eq("handle", h).maybeSingle<Profile>();
    if (!hand || hand.is_house) return fail(`No fighter goes by @${h}.`);
    if (hand.id === client.id) return fail("You can't hire yourself.");
    namedId = hand.id;
  }
  // The price has to be real now (it's checked again when it's paid).
  const priceProblem = await canGive(client.id, namedId ?? "00000000-0000-0000-0000-000000000000", input.price);
  if (priceProblem) return fail(priceProblem);
  if (input.price.kind === "intel" && namedId && input.price.target === namedId) return fail("You can't pay someone with their own file.");

  const { count: open } = await db.from("contracts").select("id", { count: "exact", head: true }).eq("client_id", client.id).in("status", ["open", "taken"]);
  if ((open ?? 0) >= OPEN_CONTRACTS_PER_CLIENT) return fail(`You have ${OPEN_CONTRACTS_PER_CLIENT} contracts running. Close one first.`);

  const { data, error } = await db
    .from("contracts")
    .insert({
      client_id: client.id,
      named_hand_id: namedId,
      kind: input.kind,
      count: input.count,
      days: input.days,
      price_kind: input.price.kind,
      price_target: input.price.kind === "intel" ? input.price.target : null,
      price_skill: input.price.kind === "skill" ? input.price.skill : null,
    })
    .select("id")
    .single();
  if (error || !data) return fail("Couldn't post the contract. Try again.");
  await log(data.id as string, client.id, "posted");
  if (namedId) {
    await notify({ userId: namedId, kind: "contract_offered", title: `${name(client)} wants to hire you`, body: CONTRACT_KINDS[input.kind].task(input.count), link: "/contracts", dedupe: `contract_offered:${data.id}` });
  }
  return { ok: true, id: data.id as string };
}

async function load(id: string) {
  const { data } = await createAdminClient().from("contracts").select("*").eq("id", id).maybeSingle<Contract>();
  return data;
}

export async function takeContract(hand: Profile, id: string): Promise<Result> {
  const why = eligible(hand);
  if (why) return fail(why);
  const c = await load(id);
  if (!c || c.status !== "open") return fail("That contract isn't open.");
  if (c.client_id === hand.id) return fail("You posted this one.");
  if (c.named_hand_id && c.named_hand_id !== hand.id) return fail("This one was offered to someone else.");
  if (c.price_kind === "intel" && c.price_target === hand.id) return fail("The price is your own file. Pass on this one.");
  if (c.price_kind === "skill" && (await canGive(c.client_id, hand.id, priceOf(c)))) return fail("You can't be paid in that lesson: you may already know it.");
  const now = new Date();
  const due = new Date(now.getTime() + c.days * 86_400_000);
  const { data } = await createAdminClient()
    .from("contracts")
    .update({ status: "taken", hand_id: hand.id, taken_at: now.toISOString(), due_at: due.toISOString() })
    .eq("id", c.id)
    .eq("status", "open")
    .select("id");
  if (!data?.length) return fail("Somebody took it first.");
  await log(c.id, hand.id, "taken");
  await notify({ userId: c.client_id, kind: "contract_taken", title: `${name(hand)} took your contract`, body: CONTRACT_KINDS[c.kind].task(c.count), link: "/contracts", dedupe: `contract_taken:${c.id}` });
  return { ok: true };
}

export async function cancelContract(client: Profile, id: string): Promise<Result> {
  const { data } = await createAdminClient().from("contracts").update({ status: "cancelled", settled_at: new Date().toISOString() }).eq("id", id).eq("client_id", client.id).eq("status", "open").select("id");
  if (!data?.length) return fail("Only an open contract can be called off. Once it's taken, the hand gets their chance.");
  await log(id, client.id, "cancelled");
  return { ok: true };
}

/** How much of the job is done: counted by the game from what happened after it was taken. */
export async function progressOf(c: Contract): Promise<number> {
  if (!c.hand_id || !c.taken_at) return 0;
  const db = createAdminClient();
  const until = c.due_at ?? new Date().toISOString();
  if (c.kind === "sparring") {
    const { count } = await db
      .from("fights")
      .select("id", { count: "exact", head: true })
      .eq("status", "finished")
      .in("mode", ["live", "card"])
      // One filter, both orders: (client vs hand) or (hand vs client).
      .or(`and(challenger_id.eq.${c.client_id},opponent_id.eq.${c.hand_id}),and(challenger_id.eq.${c.hand_id},opponent_id.eq.${c.client_id})`)
      .gt("finished_at", c.taken_at)
      .lte("finished_at", until);
    return count ?? 0;
  }
  if (c.kind === "ghost_work") {
    const { count } = await db
      .from("fights")
      .select("id", { count: "exact", head: true })
      .eq("status", "finished")
      .eq("mode", "ghost")
      .eq("challenger_id", c.hand_id)
      .eq("opponent_id", c.client_id)
      .gt("finished_at", c.taken_at)
      .lte("finished_at", until);
    return count ?? 0;
  }
  const { data: marks } = await db.from("marks").select("id").eq("author_id", c.client_id);
  const ids = (marks ?? []).map((m) => m.id as string);
  if (!ids.length) return 0;
  const { count } = await db
    .from("mark_answers")
    .select("mark_id", { count: "exact", head: true })
    .eq("fighter_id", c.hand_id)
    .in("mark_id", ids)
    .gt("created_at", c.taken_at)
    .lte("created_at", until);
  return count ?? 0;
}

/**
 * The hand says the job is done. The game counts it; if it holds up, the
 * client's price is handed over at once. If the price can't be paid any more
 * (the file went stale, the lesson is cooling down), the contract is marked
 * failed and both sides see why: the client's record shows it.
 */
export async function deliverContract(hand: Profile, id: string): Promise<Result> {
  const c = await load(id);
  if (!c || c.hand_id !== hand.id) return fail("That isn't your job.");
  if (c.status !== "taken") return fail("That contract is already settled.");
  if (c.due_at && Date.parse(c.due_at) < Date.now()) {
    await expire(c);
    return fail("The deadline passed before it was done.");
  }
  const done = await progressOf(c);
  if (done < c.count) return fail(`Not yet: ${done} of ${c.count} done.`);
  const db = createAdminClient();
  const { data: claimed } = await db.from("contracts").update({ status: "paid", settled_at: new Date().toISOString() }).eq("id", c.id).eq("status", "taken").select("id");
  if (!claimed?.length) return fail("That contract is already settled.");
  await log(c.id, hand.id, "delivered", `${done} of ${c.count}`);
  const price = priceOf(c);
  const problem = await canGive(c.client_id, hand.id, price);
  const paid = problem ? { ok: false as const, error: problem } : await deliver(c.client_id, hand.id, price);
  if (!paid.ok) {
    await db.from("contracts").update({ status: "failed" }).eq("id", c.id);
    await log(c.id, null, "failed", `The client couldn't pay: ${paid.error}`);
    await notify({ userId: c.client_id, kind: "contract_failed", title: "You couldn't pay a contract", body: paid.error, link: "/contracts", dedupe: `contract_failed:${c.id}` });
    return fail(`The job's done, but the client couldn't pay: ${paid.error} It's on their record.`);
  }
  await log(c.id, null, "paid");
  await notify({ userId: c.client_id, kind: "contract_paid", title: `${name(hand)} finished your contract`, body: "The price was handed over.", link: "/contracts", dedupe: `contract_paid:${c.id}` });
  return { ok: true };
}

async function expire(c: Contract) {
  const { data } = await createAdminClient().from("contracts").update({ status: "expired", settled_at: new Date().toISOString() }).eq("id", c.id).eq("status", "taken").select("id");
  if (data?.length) await log(c.id, null, "expired");
}

/** Taken contracts past their deadline close as expired: nothing is paid. Runs when the board loads. */
export async function expireOverdue() {
  const { data } = await createAdminClient().from("contracts").select("*").eq("status", "taken").lt("due_at", new Date().toISOString());
  for (const c of (data ?? []) as Contract[]) await expire(c);
}

/** A fighter's record: jobs done as a hand, and contracts they paid or failed to pay as a client. */
export async function contractRecord(userId: string) {
  const db = createAdminClient();
  const [{ count: done }, { count: paid }, { count: failed }] = await Promise.all([
    db.from("contracts").select("id", { count: "exact", head: true }).eq("hand_id", userId).in("status", ["paid", "failed"]),
    db.from("contracts").select("id", { count: "exact", head: true }).eq("client_id", userId).eq("status", "paid"),
    db.from("contracts").select("id", { count: "exact", head: true }).eq("client_id", userId).eq("status", "failed"),
  ]);
  return { done: done ?? 0, paid: paid ?? 0, unpaid: failed ?? 0 };
}
