import { getViewer } from "@/lib/auth";
import { inFightNow, isOnline, onlineFighters, recentlySeen } from "@/lib/game/presence";
import { regularsOf } from "@/lib/game/regulars";
import { ago, name } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { PlayersDock, type DockPerson } from "@/components/players-dock";

/**
 * Who's in the club, beside every page: a column on a laptop, a slim rail of
 * faces on the right edge of a phone. Built on the presence ping the header
 * already sends once a minute. Your regulars sit at the top (they used to be
 * a dashboard panel), so finding people happens in one place.
 */
export async function PlayersPanel() {
  const { profile: me } = await getViewer();
  if (!me) return null;
  const [online, recent, regulars] = await Promise.all([onlineFighters(me.id, 12), recentlySeen(me.id, 6), regularsOf(me.id)]);
  const t = await getT();
  const timeAgo = (iso: string) => ago(t.locale, iso);
  const busy = await inFightNow([...online, ...regulars].map((p) => p.id));
  const person = (p: (typeof online)[number], doing: string): DockPerson => ({ handle: p.handle, name: name(p), face: p.avatar_style ?? null, doing });
  return (
    <PlayersDock
      online={online.map((p) => person(p, busy.has(p.id) ? t("dock.inFight") : t("dock.here")))}
      recent={recent.map((p) => person(p, p.last_seen_at ? timeAgo(p.last_seen_at) : ""))}
      regulars={regulars.map((p) => ({
        ...person(p, busy.has(p.id) ? t("dock.inFight") : isOnline(p) ? t("dock.here") : p.last_seen_at ? timeAgo(p.last_seen_at) : ""),
        here: isOnline(p),
      }))}
    />
  );
}
