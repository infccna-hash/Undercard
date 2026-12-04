import Link from "next/link";
import type { Metadata } from "next";
import { FighterAvatar } from "@/components/game-ui";
import { requireFighter } from "@/lib/auth";
import { name } from "@/lib/format";

export const metadata: Metadata = { title: "The racks" };

interface Piece {
  slug: string;
  fighter_handle: string;
  tier: number;
  name: string;
  blurb: string;
  owner_id: string | null;
  earned_at: string | null;
  price_cents: number;
}

const TIER_LABEL = ["", "Rookie", "Contender", "Signed"];
const money = (cents: number) => (cents > 0 ? `${(cents / 100).toFixed(2)} DZD` : "not for sale");

/**
 * The racks: 24 pieces in the world, one per house fighter per tier. Whoever
 * takes a tier first owns that piece for good, so this is a record of who got
 * there first — not a shop shelf that refills.
 */
export default async function RacksPage() {
  const { supabase } = await requireFighter();
  const { data } = await supabase
    .from("items")
    .select("slug, fighter_handle, tier, name, blurb, owner_id, earned_at, price_cents")
    .order("fighter_handle")
    .order("tier");
  const pieces = (data ?? []) as Piece[];

  const ownerIds = [...new Set(pieces.map((p) => p.owner_id).filter(Boolean))] as string[];
  const { data: owners } = ownerIds.length
    ? await supabase.from("profiles").select("id, handle, display_name, avatar_style").in("id", ownerIds)
    : { data: [] };
  const byId = new Map((owners ?? []).map((o) => [o.id as string, o]));

  const byFighter = new Map<string, Piece[]>();
  for (const p of pieces) byFighter.set(p.fighter_handle, [...(byFighter.get(p.fighter_handle) ?? []), p]);

  const taken = pieces.filter((p) => p.owner_id).length;

  return (
    <div className="space-y-12">
      <header>
        <h1 className="display-pop text-5xl sm:text-6xl">The racks</h1>
        <p className="mt-4 max-w-2xl text-lg font-medium">
          Every fighter in the Basement has a rack: three pieces hanging in his corner. Beat him at a tier and his piece is
          yours — if nobody reached it first. There are {pieces.length} in the world and each one is taken once.
        </p>
        <p className="mt-3 text-sm font-bold uppercase tracking-wide text-ink/60">
          {taken} of {pieces.length} claimed
        </p>
      </header>

      <div className="space-y-10">
        {[...byFighter.entries()].map(([handle, list]) => {
          const holder = list.find((p) => p.owner_id)?.owner_id;
          const who = holder ? byId.get(holder) : null;
          return (
            <section key={handle} className="rounded-2xl border-2 border-ink bg-card p-5 shadow-[3px_3px_0_#000]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {who ? (
                    <FighterAvatar handle={who.handle as string} face={(who.avatar_style as number | null) ?? null} size={34} />
                  ) : null}
                  <h2 className="display-pop text-2xl">
                    <Link href={`/fighters/${handle}`} className="hover:underline">
                      {handle.replace(/_/g, " ")}
                    </Link>
                  </h2>
                </div>
                <p className="text-xs font-bold uppercase tracking-wide text-ink/50">
                  {list.filter((p) => p.owner_id).length} of {list.length} taken
                </p>
              </div>
              <ul className="mt-4 grid gap-3 sm:grid-cols-3">
                {list.map((p) => {
                  const o = p.owner_id ? byId.get(p.owner_id) : null;
                  return (
                    <li key={p.slug} className={`rounded-xl border-2 p-3 ${o ? "border-ink bg-volt-soft" : "border-dashed border-ink/40"}`}>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-ink/50">{TIER_LABEL[p.tier]}</p>
                      <p className="mt-1 font-bold leading-tight">{p.name}</p>
                      <p className="mt-1 text-sm text-ink/70">{p.blurb}</p>
                      <p className="mt-3 text-sm font-bold">
                        {o ? (
                          <Link href={`/fighters/${o.handle}`} className="underline">
                            held by {name(o as never)}
                          </Link>
                        ) : (
                          <span className="text-ink/50">{money(p.price_cents)}</span>
                        )}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
