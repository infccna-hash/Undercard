"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cancelBlitz, checkBlitz, findBlitz } from "@/app/actions/blitz";
import { useT } from "@/lib/i18n/client";

/** "Find a blitz fight": joins the queue, waits (checking in every few seconds), and opens the fight when paired. */
export function BlitzFinder() {
  const t = useT();
  const router = useRouter();
  const [state, setState] = useState<"idle" | "joining" | "waiting">("idle");
  const [others, setOthers] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [since, setSince] = useState(0);
  const [, tick] = useState(0);
  const waiting = useRef(false);

  const go = (id: string) => {
    waiting.current = false;
    router.push(`/fights/${id}`);
  };

  const start = async () => {
    setError(null);
    setState("joining");
    const r = await findBlitz();
    if ("error" in r) {
      setError(r.error);
      setState("idle");
    } else if ("fightId" in r) go(r.fightId);
    else if (r.waiting) {
      waiting.current = true;
      setOthers(r.others);
      setSince(Date.now());
      setState("waiting");
    } else setState("idle");
  };

  const stop = async () => {
    waiting.current = false;
    setState("idle");
    await cancelBlitz();
  };

  useEffect(() => {
    if (state !== "waiting") return;
    const poll = window.setInterval(async () => {
      if (!waiting.current) return;
      const r = await checkBlitz();
      if ("fightId" in r) go(r.fightId);
      else if (r.waiting) setOthers(r.others);
      else if (waiting.current) {
        // Dropped from the queue (the tab slept too long): get back in line.
        void start();
      }
    }, 2500);
    const clock = window.setInterval(() => tick((x) => x + 1), 1000);
    const leave = () => {
      if (waiting.current) void cancelBlitz();
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(clock);
      window.removeEventListener("pagehide", leave);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const secs = state === "waiting" ? Math.floor((Date.now() - since) / 1000) : 0;
  return (
    <div className="card-game flex flex-wrap items-center justify-between gap-3 px-4 py-3" style={{ background: state === "waiting" ? "#fff6c2" : undefined }}>
      <div className="min-w-0">
        <p className="game text-base">{t("blitz.title")}</p>
        <p className="text-sm font-medium" role="status">
          {state === "waiting"
            ? `${t("blitz.looking")} ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")} · ${t("blitz.others", { n: others })}`
            : error ?? t("blitz.hint")}
        </p>
      </div>
      {state === "waiting" ? (
        <button type="button" onClick={stop} className="btn-quiet">
          {t("blitz.cancel")}
        </button>
      ) : (
        <button type="button" onClick={start} disabled={state === "joining"} className="btn">
          {state === "joining" ? t("blitz.joining") : t("blitz.find")}
        </button>
      )}
    </div>
  );
}
