import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { name } from "@/lib/format";
import type { ChronicleEntry, Fight, FightRound, Profile } from "@/lib/types";
import {
  LORE_PAGES,
  checkVow,
  isHourOpen,
  isSmallHours,
  qualifiesAsLegend,
  type LorePage,
} from "@/lib/cult";
import { NAMED_COMBOS, RULES, type BeatTag, type NamedCombo } from "./engine";
import { seededRng } from "./bots";

/**
 * The cult layer's side effects. Everything here is idempotent: pages and
 * chronicle entries are keyed, so a retried request or a race writes nothing twice.
 * None of it can fail a fight: callers run it after the result is settled.
 */

type Db = ReturnType<typeof createAdminClient>;

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

/** Unlock a page. Returns true only the first time. Finding every other page unlocks the last one. */
export async function unlockPage(userId: string, page: LorePage, fightId: string | null = null, db: Db = createAdminClient()) {
  const { error } = await db.from("lore_unlocks").insert({ user_id: userId, page, fight_id: fightId });
  if (error) return false;
  if (page !== "the_last_page") {
    const { count } = await db.from("lore_unlocks").select("page", { count: "exact", head: true }).eq("user_id", userId);
    if ((count ?? 0) >= LORE_PAGES.length - 1) {
      await db.from("lore_unlocks").insert({ user_id: userId, page: "the_last_page", fight_id: fightId });
    }
  }
  return true;
}

export async function pagesFor(userId: string) {
  const { data } = await createAdminClient().from("lore_unlocks").select("page, fight_id, unlocked_at").eq("user_id", userId);
  return (data ?? []) as { page: LorePage; fight_id: string | null; unlocked_at: string }[];
}

// ---------------------------------------------------------------------------
// The Chronicle
// ---------------------------------------------------------------------------

type ChronicleInput = Pick<ChronicleEntry, "key" | "kind" | "subject_id" | "line"> &
  Partial<Pick<ChronicleEntry, "other_id" | "chapter_id" | "fight_id">>;

export async function chronicle(entry: ChronicleInput, db: Db = createAdminClient()) {
  const { error } = await db.from("chronicle").insert({
    other_id: null,
    chapter_id: null,
    fight_id: null,
    ...entry,
  });
  return !error;
}

/** Pick one phrasing per event, the same one every time the event is written. */
function phrase(key: string, options: string[]) {
  return options[Math.floor(seededRng(key)() * options.length)];
}

export const LINES = {
  comeback: (w: string, l: string) => [
    `${w} was down to almost nothing against ${l} and came back anyway.`,
    `${l} had ${w} finished. ${w} disagreed.`,
    `Everyone watching had written ${w} off. ${l} found out why you don't.`,
  ],
  giant_slayer: (w: string, l: string, gap: number) => [
    `${w} took down ${l}, who stood ${gap} respect above them.`,
    `${gap} respect between them, and ${w} still put ${l} on the floor.`,
  ],
  named_finish: (w: string, l: string, combo: string) => [
    `${w} finished ${l} with the ${combo}.`,
    `The last thing ${l} saw was the ${combo}. ${w} threw it.`,
  ],
  first_name: (w: string, combo: string) => [
    `The ${combo} was landed for the first time. ${w} threw it.`,
    `Nobody had landed the ${combo} until ${w} did.`,
  ],
  house_cleaner: (w: string) => [`${w} beat every fighter in the Basement.`, `The Basement has nothing left to teach ${w}.`],
  card_champion: (w: string) => [`${w} won their chapter's fight card.`, `${w} came through the whole fight card standing.`],
  keeper: (w: string) => [`${w} beat the Keeper during the Hour. He wrote it down himself.`],
  hall: (w: string, legend: string) => [`${w} beat the ghost of ${legend}, a legend of the Basement.`],
  legend: (w: string, vow: string | null) =>
    vow ? [`${w} became a legend. Their vow: “${vow}”`] : [`${w} became a legend. They never spoke a vow.`],
};

// ---------------------------------------------------------------------------
// After a fight
// ---------------------------------------------------------------------------

/**
 * Runs once per finished fight (finishFight only calls it from the request
 * that flipped the fight to finished). Hands out pages, writes the Chronicle
 * and crowns legends.
 */
export async function afterFight(fight: Fight, winner: "a" | "b" | null, pa: Profile, pb: Profile, now = new Date()) {
  const db = createAdminClient();
  const practice = fight.mode === "house" || fight.mode === "ghost";

  const [{ data: roundData }, { data: scarData }] = await Promise.all([
    db.from("fight_rounds").select("round, tags").eq("fight_id", fight.id).order("round", { ascending: true }),
    db.from("scars").select("user_id, kind").eq("fight_id", fight.id),
  ]);
  const rounds = (roundData ?? []) as Pick<FightRound, "round" | "tags">[];
  const tagsOf = (r: { tags: unknown }) => (Array.isArray(r.tags) ? (r.tags as BeatTag[]) : []);
  const scarsNow = (scarData ?? []) as { user_id: string; kind: string }[];

  const sides = [
    { p: pa, other: pb, side: "a" as const, present: !pa.is_house },
    // Side B is only really there in live and card fights.
    { p: pb, other: pa, side: "b" as const, present: !pb.is_house && !practice },
  ];

  for (const { p, other, side, present } of sides) {
    if (!present) continue;
    const won = winner === side;
    const lost = winner !== null && !won;
    const maxHp = (side === "a" ? fight.a_max_hp : fight.b_max_hp) ?? RULES.baseHp;
    const pages: LorePage[] = ["first_night"];
    if (lost) pages.push("the_count");
    if (maxHp <= RULES.baseHp - 3 * RULES.hpPerBruise) pages.push("old_wounds");
    if (rounds.some((r) => tagsOf(r).some((t) => t.kind === "counter" && t.side === side))) pages.push("the_answer");
    if (fight.mode === "ghost") pages.push("the_ghost");
    if (isSmallHours(now)) pages.push("the_clock");
    if (isHourOpen(now)) pages.push("the_hour");
    if (scarsNow.some((s) => s.user_id === p.id && s.kind === "house_cleaner")) pages.push("the_basement");
    if (won && fight.mode === "house" && other.handle === "the_keeper") pages.push("the_keeper");
    if (won && fight.mode === "ghost" && other.legend_at) pages.push("the_hall");
    for (const page of pages) await unlockPage(p.id, page, fight.id, db);

    // The Chronicle: what the rest of the club gets to read about.
    const w = name(p), l = name(other);
    const mine = (kind: string) => scarsNow.some((s) => s.user_id === p.id && s.kind === kind);
    const base = { subject_id: p.id, other_id: other.id, chapter_id: fight.chapter_id, fight_id: fight.id };
    if (won && !practice) {
      if (mine("comeback")) {
        const key = `comeback:${fight.id}:${p.id}`;
        await chronicle({ ...base, key, kind: "comeback", line: phrase(key, LINES.comeback(w, l)) }, db);
      }
      if (mine("giant_slayer")) {
        const key = `giant_slayer:${fight.id}:${p.id}`;
        const gap = other.respect - p.respect;
        await chronicle({ ...base, key, kind: "giant_slayer", line: phrase(key, LINES.giant_slayer(w, l, gap)) }, db);
      }
      const last = rounds[rounds.length - 1];
      const finisher = last ? tagsOf(last).find((t) => t.kind === "combo" && t.side === side) : undefined;
      if (fight.end_reason === "knockout" && finisher?.kind === "combo") {
        const key = `named_finish:${fight.id}:${p.id}`;
        const combo = NAMED_COMBOS[finisher.combo].label;
        await chronicle({ ...base, key, kind: "named_finish", line: phrase(key, LINES.named_finish(w, l, combo)) }, db);
      }
    }
    if (mine("house_cleaner")) {
      const key = `house_cleaner:${p.id}`;
      await chronicle({ ...base, other_id: null, key, kind: "house_cleaner", line: phrase(key, LINES.house_cleaner(w)) }, db);
    }
    if (won && fight.mode === "house" && other.handle === "the_keeper") {
      const key = `keeper:${fight.id}:${p.id}`;
      await chronicle({ ...base, key, kind: "keeper", line: phrase(key, LINES.keeper(w)) }, db);
    }
    if (won && fight.mode === "ghost" && other.legend_at) {
      // Once per legend: the first time you beat their ghost is the story.
      const key = `hall:${p.id}:${other.id}`;
      await chronicle({ ...base, key, kind: "hall", line: phrase(key, LINES.hall(w, l)) }, db);
    }

    if (!practice) await crownIfLegend(p.id, db);
  }
}

/** Make a fighter a legend the moment they qualify. Happens once, ever. */
export async function crownIfLegend(userId: string, db: Db = createAdminClient()) {
  const [{ data: p }, { count }] = await Promise.all([
    db.from("profiles").select("*").eq("id", userId).maybeSingle<Profile>(),
    db.from("scars").select("kind", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  if (!p || p.legend_at || !qualifiesAsLegend(p, count ?? 0)) return false;
  const { data: crowned } = await db
    .from("profiles")
    .update({ legend_at: new Date().toISOString() })
    .eq("id", userId)
    .is("legend_at", null)
    .select("id");
  if (!crowned?.length) return false;
  const key = `legend:${userId}`;
  await chronicle({ key, kind: "legend", subject_id: userId, line: LINES.legend(name(p), p.vow)[0] }, db);
  return true;
}

/** A named combo landed for the first time by this fighter. */
export async function afterDiscovery(userId: string, combo: NamedCombo, fightId: string) {
  const db = createAdminClient();
  await unlockPage(userId, "a_name", fightId, db);
  const { data: mine } = await db.from("combo_discoveries").select("combo").eq("user_id", userId);
  if (new Set((mine ?? []).map((d) => d.combo as string)).size >= Object.keys(NAMED_COMBOS).length) {
    await unlockPage(userId, "every_name", fightId, db);
  }
  // The very first person ever to land a name goes in the Chronicle.
  const { data: firsts } = await db
    .from("combo_discoveries")
    .select("user_id")
    .eq("combo", combo)
    .order("discovered_at", { ascending: true })
    .limit(1);
  if (firsts?.[0]?.user_id === userId) {
    const { data: p } = await db.from("profiles").select("handle, display_name").eq("id", userId).maybeSingle();
    const key = `first_name:${combo}`;
    await chronicle(
      { key, kind: "first_name", subject_id: userId, fight_id: fightId, line: phrase(key, LINES.first_name(name(p), NAMED_COMBOS[combo].label)) },
      db,
    );
  }
}

export async function chronicleCardChampion(userId: string, fightId: string | null) {
  const db = createAdminClient();
  const [{ data: p }, { data: f }] = await Promise.all([
    db.from("profiles").select("handle, display_name").eq("id", userId).maybeSingle(),
    fightId ? db.from("fights").select("chapter_id, card_id").eq("id", fightId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const key = `card_champion:${f?.card_id ?? fightId}:${userId}`;
  await chronicle(
    { key, kind: "card_champion", subject_id: userId, chapter_id: f?.chapter_id ?? null, fight_id: fightId, line: phrase(key, LINES.card_champion(name(p))) },
    db,
  );
  await crownIfLegend(userId, db);
}

// ---------------------------------------------------------------------------
// Vows
// ---------------------------------------------------------------------------

export async function takeVow(user: Profile, raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const checked = checkVow(raw);
  if (!checked.ok) return checked;
  const db = createAdminClient();
  const { data } = await db
    .from("profiles")
    .update({ vow: checked.vow, vow_at: new Date().toISOString() })
    .eq("id", user.id)
    .is("vow", null)
    .select("id");
  if (!data?.length) return { ok: false, error: "You've already spoken your vow. It stays." };
  await unlockPage(user.id, "the_vow", null, db);
  return { ok: true };
}
