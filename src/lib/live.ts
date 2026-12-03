"use client";

import { useEffect, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

type Supa = ReturnType<typeof createClient>;

export interface LiveOptions {
  /** A unique channel name. */
  name: string;
  /** Add the .on(...) listeners to the channel. Call `changed()` from them. */
  listen: (channel: RealtimeChannel, changed: () => void) => RealtimeChannel;
  /** Something changed (or might have while we weren't listening): update the screen. */
  onChange: () => void;
  /**
   * A cheap check run every `pollMs` while the page is visible, in case the
   * socket is quietly dead (phones put it to sleep). Return true if anything
   * changed. Leave it out to rely on the socket and on resume alone.
   */
  poll?: (supabase: Supa) => Promise<boolean>;
  pollMs?: number;
  enabled?: boolean;
}

/**
 * Realtime that survives phones: a sleeping screen, a backgrounded tab, a
 * dropped connection or an expired login all kill the socket without a word.
 * So: sign the socket in before joining, rejoin with backoff when it errors
 * or closes, catch up whenever the page comes back (visible, focused, back
 * online, restored from the back/forward cache), and while the page is in
 * view, a light poll as a safety net.
 */
export function useLive({ name, listen, onChange, poll, pollMs = 12_000, enabled = true }: LiveOptions) {
  const onChangeRef = useRef(onChange);
  const pollRef = useRef(poll);
  const listenRef = useRef(listen);
  onChangeRef.current = onChange;
  pollRef.current = poll;
  listenRef.current = listen;

  useEffect(() => {
    if (!enabled) return;
    const supabase = createClient();
    let channel: RealtimeChannel | null = null;
    let joined = false;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let lastCatchUp = 0;

    // Several row updates land together when a turn settles: refresh once.
    let pending: ReturnType<typeof setTimeout> | null = null;
    const changed = () => {
      if (pending) return;
      pending = setTimeout(() => {
        pending = null;
        if (!stopped) onChangeRef.current();
      }, 250);
    };

    const join = async () => {
      if (stopped) return;
      if (channel) {
        await supabase.removeChannel(channel);
        channel = null;
      }
      joined = false;
      // RLS decides which rows the socket may hear about, so it must carry a fresh login.
      try {
        const { data } = await supabase.auth.getSession();
        if (data.session?.access_token) await supabase.realtime.setAuth(data.session.access_token);
      } catch {
        /* the poll and resume still cover us */
      }
      if (stopped) return;
      channel = listenRef.current(supabase.channel(`${name}:${Math.random().toString(36).slice(2, 8)}`), changed);
      channel.subscribe((status) => {
        if (stopped) return;
        if (status === "SUBSCRIBED") {
          if (attempts > 0) changed(); // rejoined: we may have missed something while out
          joined = true;
          attempts = 0;
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          joined = false;
          if (retry) return;
          attempts++;
          retry = setTimeout(() => {
            retry = null;
            void join();
          }, Math.min(30_000, 1000 * 2 ** Math.min(attempts, 5)));
        }
      });
    };

    const catchUp = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastCatchUp < 1500) return; // focus + visibilitychange fire together
      lastCatchUp = now;
      changed();
      if (!joined && !retry) void join();
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") catchUp();
    };

    void join();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", catchUp);
    window.addEventListener("online", catchUp);
    window.addEventListener("pageshow", catchUp);
    // The service worker passes on pushes, so a notification also refreshes an open page.
    const onSw = (e: MessageEvent) => {
      if (e.data?.type === "push") changed();
    };
    navigator.serviceWorker?.addEventListener("message", onSw);

    let busy = false;
    const timer = pollRef.current
      ? setInterval(async () => {
          if (busy || document.visibilityState !== "visible" || !pollRef.current) return;
          busy = true;
          try {
            if (await pollRef.current(supabase)) changed();
          } catch {
            /* try again next time */
          } finally {
            busy = false;
          }
        }, pollMs)
      : null;

    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
      if (pending) clearTimeout(pending);
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", catchUp);
      window.removeEventListener("online", catchUp);
      window.removeEventListener("pageshow", catchUp);
      navigator.serviceWorker?.removeEventListener("message", onSw);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [name, enabled, pollMs]);
}
