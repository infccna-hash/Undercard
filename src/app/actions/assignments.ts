"use server";

import type { ActionState } from "@/lib/types";

/** Weekly assignments are retired. Kept so an old open form gets a clear answer instead of an error. */
export async function completeAssignment(_: ActionState, _form: FormData): Promise<ActionState> {
  return { error: "Weekly assignments have ended." };
}
