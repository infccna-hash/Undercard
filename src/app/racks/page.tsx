import Link from "next/link";
import type { Metadata } from "next";
import { FighterAvatar } from "@/components/game-ui";
import { requireFighter } from "@/lib/auth";
import { name } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import type { Key } from "@/lib/i18n/dict";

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


/**
 * The racks: 24 pieces in the world, one per house fighter per tier. Whoever
 * takes a tier first owns that piece for good, so this is a record of who got
 * there first — not a shop shelf that refills.
 */
export default async function RacksPage() {
  const { supabase } = await requireFighter();
  const t = await getT();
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

  // The corner the rack hangs in: the house fighter himself, by handle. The
  // avatar next to his name must be HIS, not the first fighter who took a piece
  // off him — that read as "this owner is The Wall".
  const handles = [...new Set(pieces.map((p) => p.fighter_handle))];
  const { data: corners } = handles.length
    ? await supabase.from("profiles").select("handle, display_name, avatar_style").in("handle", handles).eq("is_house", true)
    : { data: [] };
  const cornerOf = new Map((corners ?? []).map((c) => [c.handle as string, c]));

  const byFighter = new Map<string, Piece[]>();
  for (const p of pieces) byFighter.set(p.fighter_handle, [...(byFighter.get(p.fighter_handle) ?? []), p]);

  // earned_at is the lock: a piece whose holder's account is gone is still taken.
  const taken = pieces.filter((p) => p.earned_at).length;

  return (
    <div className="space-y-12">
      <header>
        <h1 className="display-pop text-5xl sm:text-6xl">{t("racks.title")}</h1>
        <p className="mt-4 max-w-2xl text-lg font-medium">
          {t("racks.intro", { n: pieces.length })}
        </p>
        <p className="mt-3 text-sm font-bold uppercase tracking-wide text-ink/60">
          {t("racks.claimed", { taken, n: pieces.length })}
        </p>
      </header>

      <div className="space-y-10">
        {[...byFighter.entries()].map(([handle, list]) => {
          const corner = cornerOf.get(handle);
          return (
            <section key={handle} className="rounded-2xl border-2 border-ink bg-card p-5 shadow-[3px_3px_0_#000]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <FighterAvatar handle={handle} face={(corner?.avatar_style as number | null) ?? null} size={34} />
                  <h2 className="display-pop text-2xl">
                    <Link href={`/fighters/${handle}`} className="hover:underline">
                      {(corner?.display_name as string | undefined) ?? handle.replace(/_/g, " ")}
                    </Link>
                  </h2>
                </div>
                <p className="text-xs font-bold uppercase tracking-wide text-ink/50">
                  {t("racks.taken", { taken: list.filter((p) => p.earned_at).length, n: list.length })}
                </p>
              </div>
              <ul className="mt-4 grid gap-3 sm:grid-cols-3">
                {list.map((p) => {
                  const o = p.owner_id ? byId.get(p.owner_id) : null;
                  return (
                    <li key={p.slug} className={`rounded-xl border-2 p-3 ${o ? "border-ink bg-volt-soft" : "border-dashed border-ink/40"}`}>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-ink/50">{"★".repeat(p.tier)} {t(`rack.tier.${p.tier}` as Key)}</p>
                      <p className="mt-1 font-bold leading-tight">{p.name}</p>
                      <p className="mt-1 text-sm text-ink/70">{p.blurb}</p>
                      <p className="mt-3 text-sm font-bold">
                        {o ? (
                          <Link href={`/fighters/${o.handle}`} className="underline">
                            {t("rack.held", { name: name(o as never) })}
                          </Link>
                        ) : p.earned_at ? (
                          <span className="text-ink/50">{t("rack.retired")}</span>
                        ) : (
                          <span className="text-ink/50">
                            {t("racks.unclaimed")}
                            {p.price_cents > 0 ? ` · ${t("racks.price", { price: (p.price_cents / 100).toFixed(2) })}` : ""}
                          </span>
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
