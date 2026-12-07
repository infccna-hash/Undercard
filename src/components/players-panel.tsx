import { getViewer } from "@/lib/auth";
import { inFightNow, onlineFighters, recentlySeen } from "@/lib/game/presence";
import { name, timeAgo } from "@/lib/format";
import { PlayersDock, type DockPerson } from "@/components/players-dock";

/**
 * Who's in the club, beside every page: a column on a laptop, a slim rail of
 * faces on the right edge of a phone. Built on the presence ping the header
 * already sends once a minute.
 */
export async function PlayersPanel() {
  const { profile: me } = await getViewer();
  if (!me) return null;
  const [online, recent] = await Promise.all([onlineFighters(me.id, 12), recentlySeen(me.id, 6)]);
  const busy = await inFightNow(online.map((p) => p.id));
  const person = (p: (typeof online)[number], doing: string): DockPerson => ({ handle: p.handle, name: name(p), face: p.avatar_style ?? null, doing });
  return (
    <PlayersDock
      online={online.map((p) => person(p, busy.has(p.id) ? "In a fight" : "Here now"))}
      recent={recent.map((p) => person(p, p.last_seen_at ? timeAgo(p.last_seen_at) : ""))}
    />
  );
}
