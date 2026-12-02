"use client";

import { useEffect } from "react";
import { heartbeat } from "@/app/actions/social";

/** Tells the server you're around, once a minute while the tab is visible. */
export function PresencePing() {
  useEffect(() => {
    const ping = () => {
      if (document.visibilityState === "visible") void heartbeat();
    };
    ping();
    const t = window.setInterval(ping, 60_000);
    document.addEventListener("visibilitychange", ping);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", ping);
    };
  }, []);
  return null;
}
