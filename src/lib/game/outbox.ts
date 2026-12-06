import "server-only";
import { boardOf } from "./board";
import { createAdminClient } from "@/lib/supabase/admin";
import { notify } from "@/lib/notify/notify";
import { name } from "@/lib/format";
import type { Fight, Profile } from "@/lib/types";
import { awardScars } from "./scars";
import { grantHouseSkill } from "./skills";
import { advanceCard } from "./cards";
import { afterFight } from "./cult";
import { settlePredictions } from "./predictions";
import { afterGrudgeFight } from "./grudges";
import { scoreWarFight } from "./wars";
import { checkMentee } from "./mentors";

/**
 * The outbox. Anything that should happen *because* something happened is an
 * event row, written in the same transaction as the thing itself where it
 * matters (settle_turn writes fight_finished and turn_resolved). drainEvents()
 * runs the handlers: inline after each request, and from the cron route for
 * anything a crashed request left behind. Handlers are idempotent (keyed
 * inserts, conditional updates), so running one twice is harmless.
 */

export type EventKind =
  | "challenge_sent"
  | "challenge_accepted"
  | "turn_resolved"
  | "fight_finished"
  | "taunt_sent"
  | "grudge_offered"
  | "grudge_finished"
  | "war_declared"
  | "war_started"
  | "war_finished"
  | "mentor_offered"
  | "mentorship_completed"
  | "intel_circulating"
  | "season_closed";

interface EventRow {
  id: number;
  kind: EventKind;
  fight_id: string | null;
  payload: Record<string, unknown>;
  claimed_at: string | null;
  attempts: number;
}

const CLAIM_TIMEOUT_MS = 2 * 60_000;
const MAX_ATTEMPTS = 8;

export async function emit(kind: EventKind, fightId: string | null, payload: Record<string, unknown> = {}) {
  await createAdminClient().from("events").insert({ kind, fight_id: fightId, payload });
}

let draining = false;

/** Process pending events. Safe to call from anywhere, any number of times. */
export async function drainEvents(max = 100) {
  if (draining) return 0; // the running loop will pick up anything new
  draining = true;
  const db = createAdminClient();
  let done = 0;
  try {
    for (let pass = 0; pass < 10 && done < max; pass++) {
      const { data } = await db.from("events").select("*").is("processed_at", null).order("id", { ascending: true }).limit(25);
      const pending = ((data ?? []) as EventRow[]).filter(
        (e) => !e.claimed_at || Date.now() - new Date(e.claimed_at).getTime() > CLAIM_TIMEOUT_MS,
      );
      if (!pending.length) break;
      let progressed = false;
      for (const ev of pending) {
        // Claim it, so two workers don't run the same event at once.
        let q = db.from("events").update({ claimed_at: new Date().toISOString(), attempts: ev.attempts + 1 }).eq("id", ev.id).is("processed_at", null);
        q = ev.claimed_at ? q.eq("claimed_at", ev.claimed_at) : q.is("claimed_at", null);
        const { data: claimed } = await q.select("id");
        if (!claimed?.length) continue;
        progressed = true;
        try {
          await handle(ev);
          await db.from("events").update({ processed_at: new Date().toISOString(), last_error: null }).eq("id", ev.id);
          done++;
        } catch (e) {
          console.error(`event ${ev.id} (${ev.kind}) failed`, e);
          const giveUp = ev.attempts + 1 >= MAX_ATTEMPTS;
          await db
            .from("events")
            .update({ claimed_at: null, last_error: String((e as Error)?.message ?? e).slice(0, 500), ...(giveUp ? { processed_at: new Date().toISOString() } : {}) })
            .eq("id", ev.id);
        }
      }
      if (!progressed) break;
    }
  } finally {
    draining = false;
  }
  return done;
}

async function people(ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter(Boolean) as string[])];
  if (!unique.length) return new Map<string, Profile>();
  const { data } = await createAdminClient().from("profiles").select("*").in("id", unique);
  return new Map(((data ?? []) as Profile[]).map((p) => [p.id, p]));
}

async function loadFight(id: string | null) {
  if (!id) return null;
  const { data } = await createAdminClient().from("fights").select("*").eq("id", id).maybeSingle<Fight>();
  return data;
}

const real = (p: Profile | undefined): p is Profile => !!p && !p.is_house;

async function handle(ev: EventRow) {
  const p = ev.payload ?? {};
  switch (ev.kind) {
    case "challenge_sent": {
      const ps = await people([p.from as string, p.to as string]);
      const from = ps.get(p.from as string), to = ps.get(p.to as string);
      if (!real(to)) return;
      await notify({
        userId: to.id,
        kind: ev.kind,
        title: p.quick ? `${name(from)} wants a blitz fight, right now` : `${name(from)} called you out`,
        body: p.quick ? "One minute a turn. It goes cold in ten minutes." : "Accept when you're ready.",
        link: `/fights/${ev.fight_id}`,
        dedupe: `challenge:${ev.fight_id}`,
      });
      return;
    }
    case "challenge_accepted": {
      const ps = await people([p.from as string, p.to as string]);
      const from = ps.get(p.from as string), to = ps.get(p.to as string);
      if (!real(to)) return;
      await notify({ userId: to.id, kind: ev.kind, title: `${name(from)} accepted. It's on.`, body: "Open the fight and make your move.", link: `/fights/${ev.fight_id}`, dedupe: `accepted:${ev.fight_id}` });
      return;
    }
    case "turn_resolved": {
      const fight = await loadFight(ev.fight_id);
      if (!fight) return;
      const turn = Number(p.turn);
      await settlePredictions(fight, turn);
      if (fight.mode !== "live" && fight.mode !== "card") return;
      if (fight.status !== "active") return; // the fight_finished notice covers the end
      // Only the fighter whose move it is now needs a nudge. Read it from the
      // fight itself, not the event: if the fight has already moved on (they
      // answered before this ran), the nudge is stale and nobody gets it.
      if (fight.simultaneous) {
        // Mind games: the exchange played out, and both of them pick the next one.
        if (fight.current_round !== turn + 2) return;
        const ps = await people([fight.challenger_id, fight.opponent_id]);
        for (const [me, them] of [[fight.challenger_id, fight.opponent_id], [fight.opponent_id, fight.challenger_id]]) {
          if (!real(ps.get(me))) continue;
          await notify({
            userId: me,
            kind: ev.kind,
            title: `The exchange with ${name(ps.get(them))} played out`,
            body: "See what happened, then lock in your next turn.",
            link: `/fights/${fight.id}`,
            dedupe: `turn:${fight.id}:${turn}:${me}`,
          });
        }
        return;
      }
      if (fight.current_round !== turn + 1) return;
      const toMove = boardOf(fight).toMove;
      const me = toMove === "a" ? fight.challenger_id : fight.opponent_id;
      const them = toMove === "a" ? fight.opponent_id : fight.challenger_id;
      const ps = await people([me, them]);
      if (real(ps.get(me))) {
        await notify({
          userId: me,
          kind: ev.kind,
          title: `Your move against ${name(ps.get(them))}`,
          body: "They've made their move. See what they did, then answer.",
          link: `/fights/${fight.id}`,
          dedupe: `turn:${fight.id}:${turn}:${me}`,
        });
      }
      return;
    }
    case "fight_finished": {
      const fight = await loadFight(ev.fight_id);
      if (!fight || fight.status !== "finished") return;
      const ps = await people([fight.challenger_id, fight.opponent_id]);
      const pa = ps.get(fight.challenger_id), pb = ps.get(fight.opponent_id);
      if (!pa || !pb) return;
      const winner = fight.winner_id === pa.id ? "a" : fight.winner_id === pb.id ? "b" : null;
      // Respect as it was going in, for scars like giant slayer and the Chronicle's lines.
      const paIn = { ...pa, respect: Number(p.respect_a ?? pa.respect) };
      const pbIn = { ...pb, respect: Number(p.respect_b ?? pb.respect) };

      await awardScars(fight, winner, paIn, pbIn);
      if (fight.mode === "house" && winner === "a") await grantHouseSkill(pa.id, pb);
      if (fight.card_id) await advanceCard(fight, fight.winner_id);
      await afterFight(fight, winner, paIn, pbIn);
      const lastTurn = Math.max(1, fight.current_round);
      await settlePredictions(fight, lastTurn);
      await afterGrudgeFight(fight);
      await scoreWarFight(fight);
      await checkMentee(fight);
      // A run at a walkout (Unfinished Business). Loaded late: business.ts imports fight-service, which imports this file.
      if (fight.mode === "ghost") await (await import("./business")).afterBusinessRun(fight);
      await notifyResult(fight, pa, pb, winner);
      return;
    }
    case "taunt_sent": {
      const ps = await people([p.from as string, p.to as string]);
      const to = ps.get(p.to as string);
      if (!real(to)) return;
      await notify({ userId: to.id, kind: ev.kind, title: `${name(ps.get(p.from as string))} left you a message`, body: `“${p.line}”`, link: `/fights/${ev.fight_id}`, dedupe: `taunt:${ev.fight_id}` });
      return;
    }
    case "grudge_offered": {
      const ps = await people([p.from as string, p.to as string]);
      const to = ps.get(p.to as string);
      if (!real(to)) return;
      await notify({ userId: to.id, kind: ev.kind, title: `${name(ps.get(p.from as string))} wants to settle it`, body: "A best-of-three grudge match. The result goes in the Chronicle.", link: `/fighters/${ps.get(p.from as string)?.handle}`, dedupe: `grudge_offer:${p.grudge_id}` });
      return;
    }
    case "grudge_finished": {
      const ps = await people([p.a as string, p.b as string]);
      for (const id of [p.a, p.b] as string[]) {
        const me = ps.get(id);
        if (!real(me)) continue;
        const won = p.winner === id;
        await notify({ userId: id, kind: ev.kind, title: p.winner ? (won ? "You won the grudge match" : "You lost the grudge match") : "The grudge match ended level", body: `Final: ${p.score}`, link: `/lore`, dedupe: `grudge_done:${p.grudge_id}:${id}` });
      }
      return;
    }
    case "war_declared": {
      const { data: target } = await createAdminClient().from("chapters").select("leader_id, name").eq("id", p.target as string).maybeSingle();
      const { data: from } = await createAdminClient().from("chapters").select("name, slug").eq("id", p.from as string).maybeSingle();
      if (!target) return;
      await notify({ userId: target.leader_id as string, kind: ev.kind, title: `${from?.name ?? "A chapter"} declared war on ${target.name}`, body: "Accept and it runs for 48 hours. Every real fight between you scores.", link: `/chapters`, dedupe: `war_declared:${p.war_id}` });
      return;
    }
    case "war_started":
    case "war_finished": {
      const db = createAdminClient();
      const { data: members } = await db.from("chapter_members").select("user_id, chapter_id").in("chapter_id", [p.chapter_a as string, p.chapter_b as string]);
      const { data: chs } = await db.from("chapters").select("id, name, slug").in("id", [p.chapter_a as string, p.chapter_b as string]);
      const nameOf = (id: unknown) => (chs ?? []).find((c) => c.id === id)?.name ?? "a chapter";
      const slugOf = (id: unknown) => (chs ?? []).find((c) => c.id === id)?.slug ?? "";
      for (const m of members ?? []) {
        const other = m.chapter_id === p.chapter_a ? p.chapter_b : p.chapter_a;
        const title =
          ev.kind === "war_started"
            ? `War with ${nameOf(other)} has started`
            : p.winner_chapter === m.chapter_id
              ? `Your chapter won the war against ${nameOf(other)}`
              : p.winner_chapter
                ? `Your chapter lost the war against ${nameOf(other)}`
                : `The war with ${nameOf(other)} ended level`;
        await notify({
          userId: m.user_id as string,
          kind: ev.kind,
          title,
          body: ev.kind === "war_started" ? "48 hours. Every real fight against them scores a point." : `Final score ${p.score}`,
          link: `/chapters/${slugOf(m.chapter_id)}`,
          dedupe: `${ev.kind}:${p.war_id}:${m.user_id}`,
        });
      }
      return;
    }
    case "mentor_offered": {
      const ps = await people([p.mentor as string]);
      await notify({ userId: p.mentee as string, kind: ev.kind, title: `${name(ps.get(p.mentor as string))} wants to vouch for you`, body: "Accept, then win your first real fight. You both earn a scar.", link: `/inbox`, dedupe: `mentor_offer:${p.mentee}:${p.mentor}` });
      return;
    }
    case "mentorship_completed": {
      const ps = await people([p.mentor as string, p.mentee as string]);
      await notify({ userId: p.mentor as string, kind: ev.kind, title: `${name(ps.get(p.mentee as string))} won their first real fight`, body: "You vouched for them. The Sponsor scar is yours.", link: `/fights/${ev.fight_id}`, dedupe: `mentor_done:${p.mentee}:m` });
      await notify({ userId: p.mentee as string, kind: ev.kind, title: "First real win", body: `${name(ps.get(p.mentor as string))} vouched for you, and you delivered. Vouched for: scar earned.`, link: `/fights/${ev.fight_id}`, dedupe: `mentor_done:${p.mentee}:e` });
      return;
    }
    case "intel_circulating": {
      await notify({ userId: p.subject as string, kind: ev.kind, title: "Your file is going around", body: "Someone just passed on what they know about how you fight. Time to change it up.", link: `/intel`, dedupe: `intel:${p.share_id ?? ev.id}` });
      return;
    }
    case "season_closed": {
      await notify({ userId: p.user as string, kind: ev.kind, title: `You finished #${p.place} in the ${p.label} season`, body: "It's in the Chronicle now.", link: `/leaderboard`, dedupe: `season:${p.season}:${p.user}` });
      return;
    }
  }
}

async function notifyResult(fight: Fight, pa: Profile, pb: Profile, winner: "a" | "b" | null) {
  const link = `/fights/${fight.id}`;
  if (fight.mode === "live" || fight.mode === "card") {
    for (const [me, them, side] of [[pa, pb, "a"], [pb, pa, "b"]] as const) {
      if (me.is_house) continue;
      const title = winner === null ? `Draw with ${name(them)}` : winner === side ? `You beat ${name(them)}` : `${name(them)} beat you`;
      const body = winner !== null && winner !== side ? "Watch the replay. Find the hole. Come back." : "Watch the replay.";
      await notify({ userId: me.id, kind: "fight_finished", title, body, link, dedupe: `finished:${fight.id}:${me.id}` });
    }
  }
  if (fight.mode === "ghost" && !pb.is_house) {
    const title = winner === "b" ? `Your ghost beat ${name(pa)}` : winner === "a" ? `${name(pa)} beat your ghost` : `Your ghost drew with ${name(pa)}`;
    await notify({ userId: pb.id, kind: "ghost_fought", title, body: "They fought how you fight. See what they found.", link, dedupe: `ghost:${fight.id}` });
  }
}
