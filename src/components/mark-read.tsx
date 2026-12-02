"use client";

import { useEffect } from "react";
import { markInboxRead } from "@/app/actions/social";

/** Opening the inbox marks everything read (after it's been shown). */
export function MarkRead({ unread }: { unread: number }) {
  useEffect(() => {
    if (unread > 0) {
      const t = window.setTimeout(() => void markInboxRead(), 1500);
      return () => window.clearTimeout(t);
    }
  }, [unread]);
  return null;
}
