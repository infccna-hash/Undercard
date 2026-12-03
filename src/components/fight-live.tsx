"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { useLive } from "@/lib/live";

/**
 * Keeps the fight page current: re-renders when the fight row changes (a turn
 * resolved, the challenge was accepted, the fight ended), when you come back
 * to the tab, and, as a safety net for phones, on a light poll of the fight's
 * turn counter while the page is on screen.
 */
export function FightLive({ fightId, round, status }: { fightId: string; round: number; status: string }) {
  const router = useRouter();
  const seen = useRef({ round, status });
  seen.current = { round, status };
  useLive({
    name: `fight:${fightId}`,
    enabled: status !== "finished" && status !== "declined" && status !== "cancelled",
    listen: (ch, changed) => ch.on("postgres_changes", { event: "UPDATE", schema: "public", table: "fights", filter: `id=eq.${fightId}` }, changed),
    onChange: () => router.refresh(),
    poll: async (supabase) => {
      const { data } = await supabase.from("fights").select("current_round, status").eq("id", fightId).maybeSingle<{ current_round: number; status: string }>();
      return !!data && (data.current_round !== seen.current.round || data.status !== seen.current.status);
    },
  });
  return null;
}
