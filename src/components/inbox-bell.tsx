"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLive } from "@/lib/live";
import { sfx } from "@/lib/audio/sound";

/** Unread count, kept live over Realtime (RLS only sends your own rows). */
export function InboxBell({ userId, unread }: { userId: string; unread: number }) {
  const [n, setN] = useState(unread);
  const router = useRouter();
  useEffect(() => setN(unread), [unread]);
  const count = useRef(unread);
  count.current = n;
  useLive({
    name: `inbox:${userId}`,
    listen: (ch, changed) =>
      ch.on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, () => {
        setN((x) => x + 1);
        sfx("bell");
        changed();
      }),
    onChange: () => router.refresh(),
    pollMs: 30_000,
    // Safety net for a sleeping socket: has the unread count moved?
    poll: async (supabase) => {
      const { count: c } = await supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null);
      if (c === null || c === count.current) return false;
      if (c > count.current) sfx("bell");
      setN(c);
      return true;
    },
  });
  return (
    <Link href="/inbox" aria-label={n ? `Inbox, ${n} unread` : "Inbox"} className="relative flex size-8 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-card hover:bg-volt-soft">
      <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden><path d="M6 10a6 6 0 0112 0v4l2 3H4l2-3z" fill="#000" /><path d="M10 19a2 2 0 004 0" stroke="#000" strokeWidth="2" fill="none" /></svg>
      {n ? <span className="game absolute -right-2 -top-2 min-w-5 rounded-full border-2 border-ink bg-p2 px-1 text-center text-[0.6rem] leading-4 text-white">{n > 9 ? "9+" : n}</span> : null}
    </Link>
  );
}
