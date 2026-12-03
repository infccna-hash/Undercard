import { NextResponse } from "next/server";
import { currentFighter } from "@/lib/auth";
import { searchFighters } from "@/lib/game/finder";
import { isOnline } from "@/lib/game/presence";
import { SLOW_DOWN, allow } from "@/lib/game/safety";

/** Type-ahead for fighter handles. Signed-in fighters only; real fighters only. */
export async function GET(req: Request) {
  const me = await currentFighter();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await allow("search", me.id))) return NextResponse.json({ fighters: [], error: SLOW_DOWN.search }, { status: 429 });
  const q = new URL(req.url).searchParams.get("q") ?? "";
  const hits = await searchFighters(me.id, q, 8);
  const now = Date.now();
  return NextResponse.json(
    { fighters: hits.map((h) => ({ handle: h.handle, name: h.display_name ?? h.handle, respect: h.respect, wins: h.wins, losses: h.losses, online: isOnline(h, now), avatar_style: h.avatar_style })) },
    { headers: { "Cache-Control": "private, max-age=10" } },
  );
}
