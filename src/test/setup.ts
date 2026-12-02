/**
 * Wires the app's server modules to the in-memory Supabase harness.
 * Tests set `globalThis.__harness` and `globalThis.__viewer` before calling app code.
 */
import { vi } from "vitest";
import type { Harness } from "./pg-supabase";
import type { Profile } from "@/lib/types";

declare global {
  // eslint-disable-next-line no-var
  var __harness: Harness | undefined;
  // eslint-disable-next-line no-var
  var __viewer: Profile | null | undefined;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => globalThis.__harness!.admin(),
}));

vi.mock("@/lib/auth", () => ({
  currentFighter: async () => globalThis.__viewer ?? null,
  getViewer: async () => ({
    supabase: globalThis.__viewer ? globalThis.__harness!.as(globalThis.__viewer.id) : null,
    user: globalThis.__viewer ? { id: globalThis.__viewer.id } : null,
    profile: globalThis.__viewer ?? null,
  }),
  requireFighter: async () => ({}),
}));

export class RedirectSignal extends Error {
  constructor(public to: string) { super(`redirect:${to}`); }
}
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new RedirectSignal(to); },
  notFound: () => { throw new Error("notFound"); },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
