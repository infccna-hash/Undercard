"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * Re-renders the fight page when the fight row changes (a round resolved,
 * the challenge was accepted, the fight ended). Fights are asynchronous, so
 * this is a nicety: reloading the page shows the same thing.
 */
export function FightLive({ fightId }: { fightId: string }) {
  const router = useRouter();
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`fight:${fightId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "fights", filter: `id=eq.${fightId}` },
        () => router.refresh(),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [fightId, router]);
  return null;
}
