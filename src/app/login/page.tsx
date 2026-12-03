import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { signIn, signUp } from "@/app/actions/auth";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; next?: string; error?: string }>;
}) {
  const { mode, next, error } = await searchParams;
  const signup = mode === "signup";
  const inviteOnly = Boolean(process.env.SIGNUP_INVITE_CODE?.trim());
  return (
    <div className="mx-auto max-w-sm pt-6">
      <h1 className="display-pop text-5xl sm:text-6xl">{signup ? "Join" : "Sign in"}</h1>
      {error ? <p className="mt-4 text-sm font-medium text-blood">That link has expired. Sign in again.</p> : null}
      {signup && inviteOnly ? (
        <p className="mt-3 text-sm text-muted">The club is invite-only. Bring the code a member gave you.</p>
      ) : null}
      <ActionForm action={signup ? signUp : signIn} className="mt-6 space-y-4">
        <input type="hidden" name="next" value={next ?? ""} />
        {signup && inviteOnly ? (
          <div>
            <label htmlFor="invite" className="label">Invite code</label>
            <input
              id="invite"
              name="invite"
              type="text"
              autoComplete="off"
              spellCheck={false}
              required
              className="field"
            />
          </div>
        ) : null}
        <div>
          <label htmlFor="email" className="label">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required className="field" />
        </div>
        <div>
          <label htmlFor="password" className="label">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete={signup ? "new-password" : "current-password"}
            minLength={signup ? 8 : undefined}
            required
            className="field"
          />
        </div>
        <SubmitButton className="w-full" pending={signup ? "Creating account…" : "Signing in…"}>
          {signup ? "Create account" : "Sign in"}
        </SubmitButton>
      </ActionForm>
      <p className="mt-6 text-sm text-muted">
        {signup ? "Already fighting? " : "New here? "}
        <Link href={signup ? "/login" : "/login?mode=signup"} className="btn-link text-ink">
          {signup ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </div>
  );
}
