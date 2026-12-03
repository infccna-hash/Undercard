"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { blitzClockOut } from "@/app/actions/blitz";
import { sfx } from "@/lib/audio/sound";

/** Seconds left on a quick fight's turn clock. Refreshes the page when it runs out. */
export function TurnClock({ until, label, blitzFightId }: { until: string; label: string; blitzFightId?: string }) {
  const router = useRouter();
  const [left, setLeft] = useState(() => Math.max(0, Math.round((new Date(until).getTime() - Date.now()) / 1000)));
  useEffect(() => {
    const t = window.setInterval(() => {
      const s = Math.max(0, Math.round((new Date(until).getTime() - Date.now()) / 1000));
      setLeft(s);
      if (s <= 10 && s > 0) sfx("tap");
      if (s === 0) {
        window.clearInterval(t);
        if (!blitzFightId) return router.refresh();
        // Blitz: the clock plays a turn for whoever ran out. Retry a little in case this clock runs ahead of the server's.
        let tries = 0;
        const out = async () => {
          const r = await blitzClockOut(blitzFightId);
          if (!r.ok && ++tries < 4) window.setTimeout(out, 1500);
          else router.refresh();
        };
        void out();
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [until, router, blitzFightId]);
  const urgent = left <= 15;
  return (
    <span className={`game inline-flex items-center gap-1.5 rounded-lg border-[2.5px] border-ink px-2 py-0.5 text-sm tabular-nums ${urgent ? "bg-p2 text-white" : "bg-volt"}`} role="timer" aria-live="off">
      {label} {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
    </span>
  );
}

/** Share a finished fight: native share sheet where there is one, WhatsApp and copy otherwise. */
export function ShareFight({ path, text }: { path: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const [url, setUrl] = useState(path);
  useEffect(() => setUrl(new URL(path, window.location.origin).toString()), [path]);
  const native = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: "Undercard", text, url });
        return;
      } catch {}
    }
    copy();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {}
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={native} className="btn px-4 py-2 text-base">Share the replay</button>
      <a href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noopener noreferrer" className="btn-quiet px-3 py-2 text-sm">WhatsApp</a>
      <button type="button" onClick={copy} className="btn-quiet px-3 py-2 text-sm">{copied ? "Copied" : "Copy link"}</button>
    </div>
  );
}
