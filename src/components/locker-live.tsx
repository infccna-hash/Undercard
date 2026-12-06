"use client";

import { useRouter } from "next/navigation";
import { useLive } from "@/lib/live";

/** Refreshes the locker room when someone in the chapter says something. */
export function LockerLive({ chapterId }: { chapterId: string }) {
  const router = useRouter();
  useLive({
    name: `locker:${chapterId}`,
    listen: (ch, changed) => ch.on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `chapter_id=eq.${chapterId}` }, changed),
    onChange: () => router.refresh(),
  });
  return null;
}
