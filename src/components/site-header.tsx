import Link from "next/link";
import { getViewer } from "@/lib/auth";
import { signOut } from "@/app/actions/auth";
import { FighterAvatar, RankBadge } from "@/components/game-ui";
import { SoundControls } from "@/components/sound-controls";
import { InboxBell } from "@/components/inbox-bell";
import { PresencePing } from "@/components/presence-ping";
import { getT } from "@/lib/i18n/server";

const NAV = [
  { href: "/dashboard", label: "nav.fights" },
  { href: "/fighters", label: "nav.fighters" },
  { href: "/gym", label: "nav.gym" },
  { href: "/puzzle", label: "nav.puzzle" },
  { href: "/intel", label: "nav.intel" },
  { href: "/lore", label: "nav.lore" },
  { href: "/loadout", label: "nav.loadout" },
  { href: "/chapters", label: "nav.chapter" },
  { href: "/assignments", label: "nav.assignment" },
  { href: "/leaderboard", label: "nav.rankings" },
] as const;

export async function SiteHeader() {
  const { supabase, user, profile } = await getViewer();
  const t = await getT();
  const { count: unread } = profile
    ? await supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", profile.id).is("read_at", null)
    : { count: 0 };
  return (
    <header className="sticky top-0 z-30 border-b-[3px] border-ink bg-card">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-1.5 px-4 py-2 sm:px-6 sm:py-2.5 lg:flex-nowrap">
        <div className="flex w-full items-center gap-3 lg:w-auto">
        <Link href={user ? "/dashboard" : "/"} className="group flex items-center gap-2" aria-label="Undercard home">
          <span
            className="game flex size-9 -rotate-6 items-center justify-center rounded-lg border-[3px] border-ink bg-p2 text-lg text-white transition-transform group-hover:rotate-0"
            style={{ boxShadow: "2px 2px 0 #000" }}
            aria-hidden
          >
            U
          </span>
          <span className="game text-2xl leading-none">Undercard</span>
        </Link>
          <div className="ml-auto flex items-center gap-1.5 lg:ml-2">
            {profile ? <InboxBell userId={profile.id} unread={unread ?? 0} /> : null}
            <SoundControls />
          </div>
          {profile ? <PresencePing /> : null}
        </div>
        {profile ? (
          <nav className="-mx-1 flex w-full flex-nowrap items-center gap-1 overflow-x-auto px-1 pb-0.5 text-sm font-bold [scrollbar-width:none] lg:mx-0 lg:w-auto lg:gap-1.5 lg:overflow-visible">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className="shrink-0 rounded-lg border-2 border-transparent px-2 py-0.5 hover:border-ink hover:bg-volt sm:px-2.5 sm:py-1">
                {t(n.label)}
              </Link>
            ))}
            <Link
              href={`/fighters/${profile.handle}`}
              className="ml-1 flex shrink-0 items-center gap-2 rounded-xl border-2 border-ink bg-paper py-0.5 pl-0.5 pr-2 hover:bg-volt-soft"
            >
              <FighterAvatar handle={profile.handle} face={profile.avatar_style} size={30} />
              <span className="tabular-nums">{profile.respect}</span>
              <RankBadge respect={profile.respect} size="sm" />
            </Link>
            <Link href="/settings" className="shrink-0 rounded-lg border-2 border-transparent px-2 py-0.5 hover:border-ink hover:bg-volt sm:px-2.5 sm:py-1">
              {t("nav.settings")}
            </Link>
            <form action={signOut}>
              <button className="shrink-0 whitespace-nowrap px-2 text-muted hover:text-p2">{t("nav.signOut")}</button>
            </form>
          </nav>
        ) : user ? (
          <form action={signOut}>
            <button className="text-sm font-bold text-muted hover:text-p2">Sign out</button>
          </form>
        ) : (
          <nav className="flex items-center gap-2 text-sm font-bold">
            <Link href="/login" className="rounded-lg px-2.5 py-1 hover:bg-volt">{t("nav.signIn")}</Link>
            <Link href="/login?mode=signup" className="btn px-3 py-1.5 text-sm">{t("nav.join")}</Link>
          </nav>
        )}
      </div>
    </header>
  );
}
