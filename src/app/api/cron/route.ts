import { NextResponse, type NextRequest } from "next/server";
import { drainEvents } from "@/lib/game/outbox";
import { closeFinishedWars } from "@/lib/game/wars";
import { closeDueSeasons } from "@/lib/game/seasons";
import { expireChallenges } from "@/lib/game/safety";
import { forgetOldMessages } from "@/lib/game/locker";

/**
 * Housekeeping: runs anything a crashed request left in the outbox, closes
 * chapter wars whose 48 hours are up, and writes last month's season into the
 * Chronicle, closes challenges nobody answered, and clears locker-room messages past 14 days. Every step is idempotent. Call it on a schedule with
 * `Authorization: Bearer $CRON_SECRET` (Vercel Cron sends this for you).
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const events = await drainEvents(500);
  await closeFinishedWars();
  const season = await closeDueSeasons();
  const expired = await expireChallenges();
  const lockerCleared = await forgetOldMessages();
  return NextResponse.json({ ok: true, events, seasonClosed: season, expired, lockerCleared });
}
