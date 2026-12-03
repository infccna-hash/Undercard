"use client";

import { useEffect, useState } from "react";
import { releasePushSubscription, savePushSubscription } from "@/app/actions/social";

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/**
 * "Add to home screen". Uses the browser's install prompt where there is one
 * (Chrome, Edge, Android); on iPhone it explains the Share menu instead.
 */
export function InstallButton() {
  const [prompt, setPrompt] = useState<PromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    setInstalled(window.matchMedia("(display-mode: standalone)").matches);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as PromptEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed) return <p className="text-sm font-semibold">Installed on this device.</p>;
  if (prompt)
    return (
      <button
        type="button"
        className="btn w-full"
        onClick={async () => {
          await prompt.prompt();
          await prompt.userChoice;
          setPrompt(null);
        }}
      >
        Add Undercard to your home screen
      </button>
    );
  if (ios) return <p className="text-sm font-semibold">To install on iPhone: tap Share, then &ldquo;Add to Home Screen&rdquo;.</p>;
  return <p className="text-sm font-medium text-muted">To install, use your browser&apos;s menu: &ldquo;Install app&rdquo; or &ldquo;Add to home screen&rdquo;.</p>;
}

/**
 * Registers the service worker on every page so the app can be installed and
 * push can reach it. Push belongs to the browser, not the account: whoever is
 * signed in here now owns this browser's notifications, and a signed-out
 * browser gets none (so two accounts on one computer don't get each other's).
 */
export function ServiceWorker({ signedIn }: { signedIn: boolean }) {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then(async (reg) => {
        const sub = await reg.pushManager?.getSubscription();
        if (!sub) return;
        if (signedIn) await savePushSubscription(sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } });
        else await releasePushSubscription(sub.endpoint);
      })
      .catch(() => {});
  }, [signedIn]);
  return null;
}
