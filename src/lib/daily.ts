import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ghostIsReady } from "@/lib/game/opponents";
import { healBruises } from "@/lib/game/engine";
import type { Fight, Profile, Scar } from "@/lib/types";
import { circulatingCount } from "@/lib/game/intel";
import { talkCount } from "@/lib/game/rumours";
import { createAdminClient } from "@/lib/supabase/admin";

const DAY = 24 * 3_600_000;
const utcMidnight = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
};

export interface Record3 { w: number; l: number; d: number }

function recordFor(me: string, fights: Fight[]): Record3 {
  const r = { w: 0, l: 0, d: 0 };
  for (const f of fights) {
    if (f.winner_id === me) r.w++;
    else if (f.winner_id === null) r.d++;
    else r.l++;
  }
  return r;
}

/**
 * Your rival: the real fighter you've met most in the last 30 days (live, card or
 * ghost fights, either way round), ties broken by the closest respect. With no
 * history yet, the real fighter closest to you in respect.
 */
export async function getRival(db: SupabaseClient, me: Profile) {
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const { data } = await db
    .from("fights")
    .select("*")
    .or(`challenger_id.eq.${me.id},opponent_id.eq.${me.id}`)
    .eq("status", "finished")
    .gt("finished_at", since)
    .limit(200);
  const fights = ((data ?? []) as Fight[]).filter((f) => f.mode !== "house");
  const counts = new Map<string, number>();
  for (const f of fights) {
    const other = f.challenger_id === me.id ? f.opponent_id : f.challenger_id;
    counts.set(other, (counts.get(other) ?? 0) + 1);
  }

  let rival: Profile | null = null;
  if (counts.size) {
    const { data: ps } = await db.from("profiles").select("*").in("id", [...counts.keys()]).eq("is_house", false);
    const candidates = (ps ?? []) as Profile[];
    candidates.sort(
      (x, y) => (counts.get(y.id)! - counts.get(x.id)!) || Math.abs(x.respect - me.respect) - Math.abs(y.respect - me.respect),
    );
    rival = candidates[0] ?? null;
  }
  if (!rival) {
    const [{ data: above }, { data: below }] = await Promise.all([
      db.from("profiles").select("*").eq("is_house", false).gt("respect", me.respect - 1).order("respect", { ascending: true }).limit(3),
      db.from("profiles").select("*").eq("is_house", false).lt("respect", me.respect + 1).order("respect", { ascending: false }).limit(3),
    ]);
    const near = ([...(above ?? []), ...(below ?? [])] as Profile[]).filter((p) => p.id !== me.id);
    near.sort((x, y) => Math.abs(x.respect - me.respect) - Math.abs(y.respect - me.respect));
    rival = near[0] ?? null;
  }
  if (!rival) return null;

  const { data: h2hData } = await db
    .from("fights")
    .select("*")
    .or(`challenger_id.eq.${me.id},opponent_id.eq.${me.id}`)
    .eq("status", "finished")
    .limit(500);
  const h2h = ((h2hData ?? []) as Fight[]).filter(
    (f) => f.mode !== "house" && (f.challenger_id === rival!.id || f.opponent_id === rival!.id),
  );
  const ghost = await ghostIsReady(rival.id);
  return { rival, record: recordFor(me.id, h2h), met: counts.get(rival.id) ?? 0, ghostReady: ghost.ready };
}

/**
 * Tonight's card: one featured fight a day. Your rival's ghost when it exists;
 * otherwise the next house fighter you haven't beaten; otherwise the house
 * fighter on the day's rotation.
 */
export async function fightNight(db: SupabaseClient, me: Profile, rival: Awaited<ReturnType<typeof getRival>>) {
  const today = utcMidnight();
  let opponent: Profile | null = null;
  let mode: "ghost" | "house" = "house";
  let why = "";

  if (rival?.ghostReady) {
    opponent = rival.rival;
    mode = "ghost";
    why = "Your rival's ghost is waiting.";
  } else {
    const { data: houseData } = await db.from("profiles").select("*").eq("is_house", true).eq("house_hidden", false).order("house_order", { ascending: true });
    const house = (houseData ?? []) as Profile[];
    const { data: wins } = await db
      .from("fights")
      .select("opponent_id")
      .eq("challenger_id", me.id)
      .eq("mode", "house")
      .eq("winner_id", me.id);
    const beaten = new Set((wins ?? []).map((w) => w.opponent_id as string));
    opponent = house.find((h) => !beaten.has(h.id)) ?? null;
    if (opponent) why = beaten.size ? `Next up in The Basement: ${beaten.size} of ${house.length} beaten.` : "Your first test in The Basement.";
    else if (house.length) {
      const day = Math.floor(Date.now() / DAY);
      opponent = house[day % house.length];
      why = "You've beaten the whole house. Tonight's rematch.";
    }
  }
  if (!opponent) return null;

  const { data: doneToday } = await db
    .from("fights")
    .select("id, winner_id")
    .eq("challenger_id", me.id)
    .eq("opponent_id", opponent.id)
    .eq("mode", mode)
    .eq("status", "finished")
    .gt("finished_at", today)
    .limit(1);
  const done = doneToday?.[0] ?? null;
  return { opponent, mode, why, done: done ? { won: done.winner_id === me.id } : null };
}

/** What happened since you last looked. */
export async function morningReport(db: SupabaseClient, me: Profile) {
  const since = me.report_seen_at;
  const [ghostRes, finishedRes, scarRes] = await Promise.all([
    db.from("fights").select("*").eq("opponent_id", me.id).eq("mode", "ghost").eq("status", "finished").gt("finished_at", since).order("finished_at", { ascending: false }).limit(20),
    db.from("fights").select("*").or(`challenger_id.eq.${me.id},opponent_id.eq.${me.id}`).eq("status", "finished").gt("finished_at", since).limit(50),
    db.from("scars").select("*").eq("user_id", me.id).gt("earned_at", since),
  ]);
  const ghostFights = (ghostRes.data ?? []) as Fight[];
  const finished = ((finishedRes.data ?? []) as Fight[]).filter((f) => f.mode === "live" || f.mode === "card");
  const scars = (scarRes.data ?? []) as Scar[];
  const healedNow = healBruises(me.bruises, (Date.now() - new Date(me.bruises_at).getTime()) / 3_600_000);
  const healed = me.bruises - healedNow;

  const ghost = { w: 0, l: 0, respect: 0 };
  for (const f of ghostFights) {
    if (f.winner_id === me.id) ghost.w++;
    else if (f.winner_id) ghost.l++;
    ghost.respect += f.respect_delta_b ?? 0;
  }
  // The street: who's passing your file around, who's talking, what's on the table, what you learned.
  const admin = createAdminClient();
  const [circulating, talk, offersRes, skillsRes] = await Promise.all([
    circulatingCount(me.id, since),
    talkCount(me.id, since),
    admin.from("offers").select("id").eq("to_id", me.id).eq("status", "pending"),
    admin.from("fighter_skills").select("skill").eq("user_id", me.id).gt("acquired_at", since),
  ]);
  const pendingOffers = (offersRes.data ?? []).length;
  const newSkills = ((skillsRes.data ?? []) as { skill: string }[]).map((r) => r.skill);

  const empty =
    !ghostFights.length && !finished.length && !scars.length && healed <= 0 &&
    !circulating && !talk && !pendingOffers && !newSkills.length;
  return { ghostFights, ghost, finished, scars, healed, circulating, talk, pendingOffers, newSkills, empty };
}
