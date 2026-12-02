import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { createProfile } from "@/app/actions/profile";
import { getViewer } from "@/lib/auth";

export const metadata: Metadata = { title: "Pick a handle" };

export default async function Onboarding() {
  const { user, profile } = await getViewer();
  if (!user) redirect("/login");
  if (profile) redirect("/dashboard");
  return (
    <div className="mx-auto max-w-md pt-6">
      <h1 className="display-pop text-5xl sm:text-6xl">Pick a handle</h1>
      <p className="mt-4 text-muted">This is how people call you out. It can&apos;t be changed later.</p>
      <ActionForm action={createProfile} className="mt-6 space-y-4">
        <div>
          <label htmlFor="handle" className="label">Handle</label>
          <div className="flex items-center gap-2">
            <span className="text-lg font-semibold text-muted">@</span>
            <input
              id="handle"
              name="handle"
              required
              pattern="[a-z0-9_]{3,20}"
              title="3 to 20 lowercase letters, numbers or underscores"
              autoCapitalize="off"
              autoComplete="username"
              className="field"
            />
          </div>
          <p className="mt-1 text-sm text-muted">3 to 20 lowercase letters, numbers or underscores.</p>
        </div>
        <div>
          <label htmlFor="display_name" className="label">Display name (optional)</label>
          <input id="display_name" name="display_name" maxLength={40} className="field" />
        </div>
        <SubmitButton pending="Saving…">Step in</SubmitButton>
      </ActionForm>
    </div>
  );
}
