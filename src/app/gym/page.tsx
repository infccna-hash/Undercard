import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar, RankBadge } from "@/components/game-ui";
import { sparHouse } from "@/app/actions/daily";
import { requireFighter } from "@/lib/auth";
import { SKILL_INFO, loadout } from "@/lib/game/engine";
import { ownedSkills } from "@/lib/game/skills";
import { name } from "@/lib/format";
import type { Chapter, Fight, Profile } from "@/lib/types";
import { campaignProgress, CHAMPION_HANDLE, type CampaignTitle } from "@/lib/game/campaign";
import { CHAMPION_TIER } from "@/lib/game/bots";
import { rackOf } from "@/lib/game/racks";
import { RackPiece } from "@/components/rack-ui";
import { getT } from "@/lib/i18n/server";
import type { Item } from "@/lib/types";

export const CAMPAIGN_TITLES: Record<CampaignTitle, string> = {
  regular: "Basement regular",
  veteran: "Basement veteran",
  legend: "Basement legend",
  champion: "Underground champion",
};
const TIER_NAME = ["", "One star", "Two stars", "Three stars"];

function Stars({ n, of = 3, size = 18 }: { n: number; of?: number; size?: number }) {
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={`${n} of ${of} stars`}>
      {Array.from({ length: of }, (_, i) => (
        <svg key={i} viewBox="0 0 24 24" width={size} height={size} aria-hidden>
          <path d="M12 2l3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.8 5.7 21.4l1.5-7.1L1.8 9.4 9 8.6z" fill={i < n ? "#ffd21f" : "#fff"} stroke="#000" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      ))}
    </span>
  );
}

export const metadata: Metadata = { title: "The Basement" };

export default async function Gym() {
  const { supabase, profile: me } = await requireFighter();
  const [{ data: houseData }, { data: fightsData }, { data: chapter }] = await Promise.all([
    supabase.from("profiles").select("*").eq("is_house", true).eq("house_hidden", false).order("house_order", { ascending: true }),
    supabase.from("fights").select("*").eq("challenger_id", me.id).eq("mode", "house").limit(2000),
    supabase.from("chapters").select("*").eq("slug", "the-basement").maybeSingle<Chapter>(),
  ]);
  const house = (houseData ?? []) as Profile[];
  const learned = new Set((await ownedSkills(me.id)).map((s) => s.skill as string));
  const fights = (fightsData ?? []) as Fight[];
  const dayAgo = Date.now() - 24 * 3_600_000;

  const stats = new Map(
    house.map((h) => {
      const vs = fights.filter((f) => f.opponent_id === h.id);
      const done = vs.filter((f) => f.status === "finished");
      return [
        h.id,
        {
          wins: done.filter((f) => f.winner_id === me.id).length,
          losses: done.filter((f) => f.winner_id === h.id).length,
          running: vs.some((f) => f.status === "active"),
          ratedToday: done.some((f) => f.rated && f.finished_at && new Date(f.finished_at).getTime() > dayAgo),
        },
      ];
    }),
  );
  const campaign = campaignProgress(
    house,
    fights.filter((f) => f.status === "finished" && f.winner_id === me.id).map((f) => ({ opponent_id: f.opponent_id, tier: f.tier ?? 1 })),
  );
  const stageOf = new Map(campaign.stages.map((st) => [st.id, st]));
  const { data: keeper } = await supabase.from("profiles").select("*").eq("handle", CHAMPION_HANDLE).maybeSingle<Profile>();
  const championRunning = fights.some((f) => f.status === "active" && f.tier === CHAMPION_TIER);

  // The racks: what each house fighter has hanging in his corner, and who holds what. Read before the fight.
  const t = await getT();
  const { data: itemsData } = await supabase.from("items").select("*").order("tier");
  const items = (itemsData ?? []) as Item[];
  const holderIds = [...new Set(items.map((i) => i.owner_id).filter((x): x is string => !!x && x !== me.id))];
  const { data: holdersData } = holderIds.length
    ? await supabase.from("profiles").select("*").in("id", holderIds)
    : { data: [] };
  const holders = new Map(((holdersData ?? []) as Profile[]).map((p) => [p.id, { handle: p.handle, label: name(p) }]));

  return (
    <div className="space-y-10">
      <header className="grid gap-6 lg:grid-cols-[1fr_22rem] lg:items-end">
        <div>
          <p className="chip mb-4 bg-volt px-3 py-1 text-sm">Open to everyone, any time</p>
          <h1 className="display-pop text-5xl sm:text-6xl">The Basement</h1>
          <p className="mt-4 max-w-xl text-lg font-medium">
            Eight house fighters, each with a habit you can learn to beat, on three difficulties. They answer straight away, so a fight
            takes a few minutes. Your first win against each one teaches you their skill; every harder win earns a star. Two stars on
            everyone opens the championship.
          </p>
        </div>
        <div className="card-game p-4">
          <div className="flex items-baseline justify-between">
            <p className="game text-lg">Campaign</p>
            <p className="game text-2xl tabular-nums">
              {campaign.stars} / {campaign.maxStars}
            </p>
          </div>
          <div className="mt-2 h-3 overflow-hidden rounded-full border-2 border-ink bg-card">
            <div className="h-full bg-volt" style={{ width: `${(campaign.stars / Math.max(1, campaign.maxStars)) * 100}%` }} />
          </div>
          <p className="mt-2 text-sm font-bold">{campaign.title ? CAMPAIGN_TITLES[campaign.title] : "No title yet"}</p>
          <p className="text-xs font-medium text-muted">
            {campaign.nextTitle
              ? `${campaign.nextTitle.stars - campaign.stars} more star${campaign.nextTitle.stars - campaign.stars === 1 ? "" : "s"} to ${CAMPAIGN_TITLES[campaign.nextTitle.title]}.`
              : campaign.champion
                ? "Every star, and the belt."
                : "Every star. The championship is waiting."}{" "}
            Each win on a harder difficulty earns a star and opens the next one.
          </p>
        </div>
      </header>

      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {house.map((h) => {
          const s = stats.get(h.id)!;
          return (
            <li key={h.id} className="card-game flex flex-col overflow-hidden">
              <div className="flex items-center gap-3 border-b-[3px] border-ink bg-paper p-3">
                <FighterAvatar handle={h.handle} face={h.avatar_style} size={56} side="p2" />
                <div className="min-w-0">
                  <p className="game truncate text-lg leading-tight">{name(h)}</p>
                  <div className="mt-1 flex items-center gap-1.5">
                    <RankBadge respect={h.respect} size="sm" />
                    <span className="text-xs font-bold tabular-nums text-muted">{h.respect}</span>
                  </div>
                </div>
              </div>
              <div className="flex flex-1 flex-col gap-3 p-3">
                <p className="flex-1 text-sm font-medium">{h.house_tell}</p>
                {loadout(h.equipped_skills).map((sk) => (
                  <p key={sk} className="rounded-lg border-2 border-dashed border-bruise/60 bg-bruise-soft px-2 py-1.5 text-xs font-bold">
                    Teaches {SKILL_INFO[sk].label}: <span className="font-medium">{SKILL_INFO[sk].blurb}</span>
                    {learned.has(sk) ? <span className="ml-1 text-win">Learned</span> : null}
                  </p>
                ))}
                {rackOf(items, h.handle).length ? (
                  <div>
                    <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted">{t("rack.heading")}</p>
                    <ul className="space-y-1.5">
                      {rackOf(items, h.handle).map((it) => (
                        <RackPiece key={it.slug} item={it} viewerId={me.id} holder={it.owner_id ? holders.get(it.owner_id) ?? null : null} t={t} />
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>
                    You: <span className="text-win">{s.wins}W</span> <span className="text-blood">{s.losses}L</span>
                  </span>
                  <Stars n={stageOf.get(h.id)?.stars ?? 0} />
                </div>
                {s.running ? (
                  <ActionForm action={sparHouse}>
                    <input type="hidden" name="handle" value={h.handle} />
                    <SubmitButton className="w-full" variant="quiet" pending="Stepping in…">
                      Resume fight
                    </SubmitButton>
                  </ActionForm>
                ) : (
                  <div className="flex gap-1.5">
                    {[1, 2, 3].map((tier) => {
                      const open = stageOf.get(h.id)?.tiers.includes(tier) ?? tier === 1;
                      return (
                        <ActionForm key={tier} action={sparHouse} className="flex-1">
                          <input type="hidden" name="handle" value={h.handle} />
                          <input type="hidden" name="tier" value={tier} />
                          <SubmitButton
                            className="w-full px-1"
                            variant={tier === (stageOf.get(h.id)?.tiers.at(-1) ?? 1) ? "solid" : "quiet"}
                            pending="…"
                            disabled={!open}
                            aria-label={`Spar on ${TIER_NAME[tier].toLowerCase()}${open ? "" : " (locked)"}`}
                            title={open ? TIER_NAME[tier] : `Beat them on ${tier - 1} star${tier === 2 ? "" : "s"} first`}
                          >
                            {"★".repeat(tier)}
                          </SubmitButton>
                        </ActionForm>
                      );
                    })}
                  </div>
                )}
                {s.ratedToday && !s.running ? <p className="text-center text-xs font-medium text-muted">Rated once today. More fights are unrated.</p> : null}
              </div>
            </li>
          );
        })}
      </ul>

      {items.length ? (
        <p className="text-center">
          <Link href="/racks" className="font-bold underline decoration-2 underline-offset-4">
            {t("rack.seeAll", { n: items.length })}
          </Link>
        </p>
      ) : null}

      {keeper ? (
        <section className="card-game-lg flex flex-wrap items-center gap-5 p-6" style={{ background: campaign.championOpen ? "#ffd21f" : "#f3f3f3" }}>
          <FighterAvatar handle={keeper.handle} face={keeper.avatar_style} size={72} side="p2" />
          <div className="min-w-0 flex-1">
            <h2 className="game text-2xl">The championship</h2>
            <p className="max-w-prose font-medium">
              {campaign.champion
                ? "You've taken the belt. Defend it any time: the Keeper at his sharpest, three turns deep, the hardest fight in the house."
                : campaign.championOpen
                  ? "The Keeper at his sharpest, three turns deep: the hardest fight in the house. Win it and you're the Underground champion."
                  : `Two stars on every house fighter opens it. You have ${campaign.stages.filter((st) => st.stars >= 2).length} of ${campaign.stages.length}.`}
            </p>
          </div>
          {campaign.championOpen ? (
            <ActionForm action={sparHouse}>
              <input type="hidden" name="handle" value={keeper.handle} />
              <input type="hidden" name="tier" value={CHAMPION_TIER} />
              <SubmitButton pending="Stepping in…">{championRunning ? "Resume the title fight" : "Fight for the belt"}</SubmitButton>
            </ActionForm>
          ) : null}
        </section>
      ) : null}

      {chapter?.house_rules?.length ? (
        <section className="card-game-lg p-6" style={{ background: "#e9defd" }}>
          <h2 className="game text-xl">House rules</h2>
          <ul className="mt-3 space-y-2">
            {chapter.house_rules.map((r) => (
              <li key={r} className="flex items-start gap-3 font-bold">
                <span aria-hidden className="mt-1.5 inline-block size-3 shrink-0 rotate-45 rounded-[3px] border-[1.5px] border-ink bg-bruise" />
                {r}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
