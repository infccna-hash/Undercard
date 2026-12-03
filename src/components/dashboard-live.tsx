"use client";

import { useRouter } from "next/navigation";
import { useLive } from "@/lib/live";

/** Keeps your fight lists current: any change to a fight you're in, plus a catch-up whenever you come back. */
export function DashboardLive({ userId }: { userId: string }) {
  const router = useRouter();
  useLive({
    name: `my-fights:${userId}`,
    listen: (ch, changed) =>
      ch
        .on("postgres_changes", { event: "*", schema: "public", table: "fights", filter: `challenger_id=eq.${userId}` }, changed)
        .on("postgres_changes", { event: "*", schema: "public", table: "fights", filter: `opponent_id=eq.${userId}` }, changed),
    onChange: () => router.refresh(),
  });
  return null;
}
