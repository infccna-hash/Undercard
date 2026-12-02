import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentWeekStart } from "@/lib/week";
import type { Fight, FightCard, FightCardMatch, Profile } from "@/lib/types";
import { freshFighter, healBruises, ruleForWeek } from "./engine";
import { awardCardChampion } from "./scars";
import { usableSkills } from "./skills";

/**
 * Weekly chapter fight card: a single-elimination bracket of the chapter's top
 * 4 or 8 fighters by respect. Bracket fights start live (no accept needed) and
 * use normal fight rules, including forfeits. A draw sends the higher seed through.
 */

type Result = { ok: true; cardId?: string } | { ok: false; error: string };

/** Seed order that keeps the top two seeds apart until the final. */
export function bracketPairs(size: 4 | 8): [number, number][] {
  return size === 4
    ? [[1, 4], [2, 3]]
    : [[1, 8], [4, 5], [2, 7], [3, 6]];
}

function bruisesNow(p: Profile) {
  return healBruises(p.bruises, (Date.now() - new Date(p.bruises_at).getTime()) / 3_600_000);
}

async function createCardFight(card: FightCard, a: Profile, b: Profile) {
  const db = createAdminClient();
  const [skA, skB] = await Promise.all([usableSkills(a), usableSkills(b)]);
  const fa = freshFighter(bruisesNow(a), skA);
  const fb = freshFighter(bruisesNow(b), skB);
  const now = new Date().toISOString();
  const { data } = await db
    .from("fights")
    .insert({
      challenger_id: a.id,
      opponent_id: b.id,
      chapter_id: card.chapter_id,
      card_id: card.id,
      mode: "card",
      status: "active",
      a_skills: skA,
      b_skills: skB,
      rule_key: ruleForWeek(currentWeekStart()),
      current_round: 1,
      a_hp: fa.hp, a_max_hp: fa.maxHp, a_stamina: fa.stamina,
      b_hp: fb.hp, b_max_hp: fb.maxHp, b_stamina: fb.stamina,
      accepted_at: now,
      last_action_at: now,
    })
    .select("id")
    .single();
  return (data?.id as string | undefined) ?? null;
}

export async function startFightCard(leader: Profile): Promise<Result> {
  const db = createAdminClient();
  const { data: membership } = await db.from("chapter_members").select("*").eq("user_id", leader.id).maybeSingle();
  if (!membership || membership.role !== "leader") return { ok: false, error: "Only the chapter leader can start the fight card." };

  const { data: chapter } = await db.from("chapters").select("*").eq("id", membership.chapter_id).single();
  if (!chapter || chapter.is_house) return { ok: false, error: "This chapter can't run a fight card." };

  const week = currentWeekStart();
  const { data: existing } = await db.from("fight_cards").select("id").eq("chapter_id", chapter.id).eq("week_start", week).maybeSingle();
  if (existing) return { ok: false, error: "This week's fight card is already on." };

  const { data: members } = await db.from("chapter_members").select("user_id").eq("chapter_id", chapter.id);
  const ids = (members ?? []).map((m) => m.user_id as string);
  const { data: peopleData } = await db.from("profiles").select("*").in("id", ids).eq("is_house", false);
  const people = ((peopleData ?? []) as Profile[]).sort((x, y) => y.respect - x.respect);
  if (people.length < 4) return { ok: false, error: "A fight card needs at least 4 members. Hand out your invite code." };

  const size: 4 | 8 = people.length >= 8 ? 8 : 4;
  const seeded = people.slice(0, size);

  const { data: card, error } = await db
    .from("fight_cards")
    .insert({ chapter_id: chapter.id, week_start: week, size })
    .select("*")
    .single<FightCard>();
  if (error?.code === "23505") return { ok: false, error: "This week's fight card is already on." };
  if (!card) return { ok: false, error: "Couldn't start the fight card. Try again." };

  const pairs = bracketPairs(size);
  for (let slot = 0; slot < pairs.length; slot++) {
    const [sa, sb] = pairs[slot];
    const a = seeded[sa - 1];
    const b = seeded[sb - 1];
    await db.from("fight_card_matches").insert({ card_id: card.id, round: 1, slot, a_id: a.id, b_id: b.id, seed_a: sa, seed_b: sb });
    const fightId = await createCardFight(card, a, b);
    await db.from("fight_card_matches").update({ fight_id: fightId }).eq("card_id", card.id).eq("round", 1).eq("slot", slot);
  }
  return { ok: true, cardId: card.id };
}

/** Called when a card fight finishes: records the winner and builds the next round. */
export async function advanceCard(fight: Fight, winnerId: string | null) {
  if (!fight.card_id) return;
  const db = createAdminClient();
  const { data: match } = await db
    .from("fight_card_matches")
    .select("*")
    .eq("card_id", fight.card_id)
    .eq("fight_id", fight.id)
    .maybeSingle<FightCardMatch>();
  if (!match || match.winner_id) return;

  // A draw sends the higher seed (lower number) through.
  const through =
    winnerId ?? ((match.seed_a ?? 99) <= (match.seed_b ?? 99) ? match.a_id : match.b_id);
  await db
    .from("fight_card_matches")
    .update({ winner_id: through })
    .eq("card_id", match.card_id)
    .eq("round", match.round)
    .eq("slot", match.slot);
  match.winner_id = through;

  const { data: card } = await db.from("fight_cards").select("*").eq("id", match.card_id).single<FightCard>();
  if (!card) return;
  const roundsTotal = card.size === 8 ? 3 : 2;

  if (match.round === roundsTotal) {
    await db
      .from("fight_cards")
      .update({ status: "finished", champion_id: through, finished_at: new Date().toISOString() })
      .eq("id", card.id)
      .eq("status", "running");
    if (through) await awardCardChampion(through, fight.id);
    return;
  }

  const siblingSlot = match.slot ^ 1;
  const { data: sibling } = await db
    .from("fight_card_matches")
    .select("*")
    .eq("card_id", card.id)
    .eq("round", match.round)
    .eq("slot", siblingSlot)
    .maybeSingle<FightCardMatch>();
  if (!sibling?.winner_id) return; // wait for the other half of the pairing

  const upper = match.slot % 2 === 0 ? match : sibling;
  const lower = match.slot % 2 === 0 ? sibling : match;
  const seedOf = (m: FightCardMatch) => (m.winner_id === m.a_id ? m.seed_a : m.seed_b);
  const nextSlot = match.slot >> 1;

  // The primary key makes this insert succeed exactly once, even if both halves finish together.
  const { error } = await db.from("fight_card_matches").insert({
    card_id: card.id,
    round: match.round + 1,
    slot: nextSlot,
    a_id: upper.winner_id,
    b_id: lower.winner_id,
    seed_a: seedOf(upper),
    seed_b: seedOf(lower),
  });
  if (error) return;

  const { data: pair } = await db.from("profiles").select("*").in("id", [upper.winner_id!, lower.winner_id!]);
  const a = (pair as Profile[]).find((p) => p.id === upper.winner_id)!;
  const b = (pair as Profile[]).find((p) => p.id === lower.winner_id)!;
  const fightId = await createCardFight(card, a, b);
  await db
    .from("fight_card_matches")
    .update({ fight_id: fightId })
    .eq("card_id", card.id)
    .eq("round", match.round + 1)
    .eq("slot", nextSlot);
}
