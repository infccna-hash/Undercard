import { NextResponse } from "next/server";
import { currentFighter } from "@/lib/auth";
import { searchFighters } from "@/lib/game/finder";
import { isOnline } from "@/lib/game/presence";

/** Type-ahead for fighter handles. Signed-in fighters only; real fighters only. */
export async function GET(req: Request) {
  const me = await currentFighter();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const q = new URL(req.url).searchParams.get("q") ?? "";
  const hits = await searchFighters(me.id, q, 8);
  const now = Date.now();
  return NextResponse.json(
    { fighters: hits.map((h) => ({ handle: h.handle, name: h.display_name ?? h.handle, respect: h.respect, wins: h.wins, losses: h.losses, online: isOnline(h, now) })) },
    { headers: { "Cache-Control": "private, max-age=10" } },
  );
}
