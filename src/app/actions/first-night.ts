"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentFighter } from "@/lib/auth";
import { ROOMS, roomMark, type RoomKey } from "@/lib/game/first-night";
import { addFirstNightMarks } from "@/lib/game/first-night-load";

/** A ceremony was seen. "go" walks into the room; anything else stays on the dashboard. */
export async function closeCeremony(form: FormData): Promise<void> {
  const me = await currentFighter();
  if (!me) redirect("/login");
  const rooms = String(form.get("rooms") ?? "").split(",").filter((k) => ROOMS.some((r) => r.key === k)) as RoomKey[];
  await addFirstNightMarks(me.id, rooms.map(roomMark));
  revalidatePath("/", "layout");
  const room = ROOMS.find((r) => r.key === rooms[0]);
  if (form.get("then") === "go" && room) redirect(room.href);
}

/** "Keep going alone" on the Pick a door step, or putting the checklist away. */
export async function chooseFirstNight(form: FormData): Promise<void> {
  const me = await currentFighter();
  if (!me) redirect("/login");
  const mark = String(form.get("mark") ?? "");
  await addFirstNightMarks(me.id, [mark]);
  revalidatePath("/", "layout");
}
