"use client";

import { useEffect, useState } from "react";
import { removePushSubscription, savePushSubscription } from "@/app/actions/social";

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

function keyBytes(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Turn phone/desktop notifications on or off for this browser. Hidden when the deployment has no push keys. */
export function PushToggle() {
  const [state, setState] = useState<"unsupported" | "off" | "on" | "blocked" | "busy">("busy");

  useEffect(() => {
    if (!KEY || !("serviceWorker" in navigator) || !("PushManager" in window)) return setState("unsupported");
    if (Notification.permission === "denied") return setState("blocked");
    navigator.serviceWorker.register("/sw.js").then(async (reg) => {
      const sub = await reg.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    }).catch(() => setState("unsupported"));
  }, []);

  if (state === "unsupported") return null;

  const turnOn = async () => {
    setState("busy");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "blocked" : "off");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(KEY!) });
      const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const res = await savePushSubscription(json);
      setState(res.ok ? "on" : "off");
    } catch {
      setState("off");
    }
  };
  const turnOff = async () => {
    setState("busy");
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await removePushSubscription(sub.endpoint);
      await sub.unsubscribe();
    }
    setState("off");
  };

  return (
    <div className="card-game flex flex-wrap items-center justify-between gap-3 p-4">
      <div>
        <p className="game text-base">Notifications on this device</p>
        <p className="text-sm font-medium text-muted">
          {state === "blocked" ? "Your browser is blocking them. Allow notifications for this site in its settings." : "Know the moment it's your turn, even with the app closed."}
        </p>
      </div>
      {state === "on" ? (
        <button type="button" onClick={turnOff} className="btn-quiet px-3 py-2 text-sm">Turn off</button>
      ) : state !== "blocked" ? (
        <button type="button" onClick={turnOn} disabled={state === "busy"} className="btn px-4 py-2 text-sm">Turn on</button>
      ) : null}
    </div>
  );
}
