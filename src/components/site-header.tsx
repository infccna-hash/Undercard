import Link from "next/link";
import { getViewer } from "@/lib/auth";
import { signOut } from "@/app/actions/auth";
import { FighterAvatar, RankBadge } from "@/components/game-ui";
import { SoundControls } from "@/components/sound-controls";
import { InboxBell } from "@/components/inbox-bell";
import { PresencePing } from "@/components/presence-ping";
import { MoreMenu } from "@/components/more-menu";
import { getT } from "@/lib/i18n/server";
import { isOpen, ROOMS } from "@/lib/game/first-night";
import { loadDeeds } from "@/lib/game/first-night-load";

/**
 * Two strips on purpose. The top one carries identity and the account (bell,
 * sound, sign out) and never scrolls, so an account control can never sit
 * off-screen. The second strip carries the club's rooms: it may slide sideways
 * on a phone, and the rarer rooms live behind "More" so the strip stays short.
 * Nothing here is allowed to widen the page.
 *
 * A new fighter sees the rooms open one at a time (lib/game/first-night.ts);
 * the ones still locked sit at the bottom of More with what opens them.
 */
const roomLink =
  "shrink-0 rounded-lg border-2 border-transparent px-2 py-0.5 hover:border-ink hover:bg-volt sm:px-2.5 sm:py-1";

export async function SiteHeader() {
  const { supabase, user, profile } = await getViewer();
  const t = await getT();
  const { count: unread } = profile
    ? await supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", profile.id).is("read_at", null)
    : { count: 0 };
  const night = profile ? await loadDeeds(profile) : null;
  const open = night ? ROOMS.filter((r) => isOpen(r, night.deeds, night.marks)) : [];
  // Locked rooms, soonest first (by what opens them), so More can name the next one.
  const SOON = ["rooms.hint.fight", "rooms.hint.win", "rooms.hint.met", "rooms.hint.skill", "rooms.hint.locker", "rooms.hint.real3", "rooms.hint.real5"];
  const soon = (hint?: string) => (hint && SOON.includes(hint) ? SOON.indexOf(hint) : SOON.length);
  const locked = night ? ROOMS.filter((r) => !isOpen(r, night.deeds, night.marks)).sort((x, y) => soon(x.hint) - soon(y.hint)) : [];
  // The Stairwell is the club's home, so it leads the strip in its own box.
  const home = open.find((r) => r.key === "stairwell");
  const strip = open.filter((r) => r.strip && r !== home);
  const more = open.filter((r) => !r.strip);
  return (
    <header className="site-header sticky top-0 z-30 border-b-[3px] border-ink bg-card">
      <div className="mx-auto flex max-w-5xl flex-col gap-1 px-4 py-2 sm:px-6 sm:py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/" className="group flex shrink-0 items-center gap-2" aria-label="Undercard home">
            <span
              className="game flex size-9 -rotate-6 items-center justify-center rounded-lg border-[3px] border-ink bg-p2 text-lg text-white transition-transform group-hover:rotate-0"
              style={{ boxShadow: "2px 2px 0 #000" }}
              aria-hidden
            >
              U
            </span>
            <span className="game hidden text-2xl leading-none sm:inline">Undercard</span>
          </Link>
          <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1.5">
            {profile ? <InboxBell userId={profile.id} unread={unread ?? 0} /> : null}
            <SoundControls />
            {profile ? (
              <form action={signOut}>
                <button className="shrink-0 whitespace-nowrap rounded-lg border-2 border-ink bg-card px-2 py-1 text-sm font-bold hover:bg-p2 hover:text-white">
                  {t("nav.signOut")}
                </button>
              </form>
            ) : null}
            {profile ? <PresencePing /> : null}
          </div>
        </div>
        {profile ? (
          /*
           * The rooms live in a strip that may scroll sideways on a phone; the
           * More menu sits OUTSIDE that strip. A dropdown inside an
           * overflow-x-auto box gets clipped by it — the panel opens into a
           * scroll container and never appears. Siblings, not children.
           */
          <nav className="flex min-w-0 items-center gap-1 text-sm font-bold" aria-label="The club">
            <div className="-mx-1 flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <Link
                href={`/fighters/${profile.handle}`}
                className="mr-1 flex shrink-0 items-center gap-2 rounded-xl border-2 border-ink bg-paper py-0.5 pl-0.5 pr-1.5 hover:bg-volt-soft"
              >
                <FighterAvatar handle={profile.handle} face={profile.avatar_style} size={30} />
                <span className="hidden tabular-nums sm:inline">{profile.respect}</span>
                <RankBadge respect={profile.respect} size="sm" />
              </Link>
              {home ? (
                <Link
                  href={home.href}
                  className="mr-1 shrink-0 rounded-lg border-2 border-ink bg-volt px-2 py-0.5 shadow-[2px_2px_0_#000] hover:bg-p2 hover:text-white sm:px-2.5 sm:py-1"
                >
                  {t(home.label)}
                </Link>
              ) : null}
              {strip.map((n) => (
                <Link key={n.href} href={n.href} className={roomLink}>
                  {t(n.label)}
                </Link>
              ))}
            </div>
            <MoreMenu className="relative shrink-0">
              <summary className={`${roomLink} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>{t("nav.more")}</summary>
              <div className="absolute right-0 top-full z-40 mt-1 w-44 rounded-xl border-2 border-ink bg-card p-1 shadow-[3px_3px_0_#000]">
                {more.map((n) => (
                  <Link key={n.href} href={n.href} className="block rounded-lg px-2 py-1.5 hover:bg-volt">
                    {t(n.label)}
                  </Link>
                ))}
                {profile.moderator ? (
                  <Link href="/admin" className="block rounded-lg px-2 py-1.5 hover:bg-volt">Moderation</Link>
                ) : null}
                {locked.length ? (
                  /* Not a list of everything you can't do yet: just how many, and the next one. */
                  <div className="mt-1 border-t-2 border-ink/20 px-2 pb-1 pt-1.5 text-xs font-medium text-muted">
                    <p>{t("rooms.more", { n: locked.length })}</p>
                    {locked[0].hint ? <p className="mt-0.5">{t("rooms.next", { room: t(locked[0].label), hint: t(locked[0].hint) })}</p> : null}
                  </div>
                ) : null}
              </div>
            </MoreMenu>
          </nav>
        ) : user ? (
          <form action={signOut}>
            <button className="text-sm font-bold text-muted hover:text-p2">{t("nav.signOut")}</button>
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
