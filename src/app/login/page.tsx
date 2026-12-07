import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { signIn, signUp } from "@/app/actions/auth";
import { getT } from "@/lib/i18n/server";
import { LanguageSwitch } from "@/components/language-switch";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; next?: string; error?: string }>;
}) {
  const { mode, next, error } = await searchParams;
  const signup = mode === "signup";
  const inviteOnly = Boolean(process.env.SIGNUP_INVITE_CODE?.trim());
  const t = await getT();
  return (
    <div className="mx-auto max-w-sm pt-6">
      <LanguageSwitch current={t.locale} label={t("lang.label")} className="mb-6" />
      <h1 className="display-pop text-5xl sm:text-6xl">{signup ? t("login.join") : t("nav.signIn")}</h1>
      {error ? <p className="mt-4 text-sm font-medium text-blood">{t("login.expired")}</p> : null}
      {signup && inviteOnly ? (
        <p className="mt-3 text-sm text-muted">{t("login.inviteOnly")}</p>
      ) : null}
      <ActionForm action={signup ? signUp : signIn} className="mt-6 space-y-4">
        <input type="hidden" name="next" value={next ?? ""} />
        {signup && inviteOnly ? (
          <div>
            <label htmlFor="invite" className="label">{t("login.invite")}</label>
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
          <label htmlFor="email" className="label">{t("login.email")}</label>
          <input id="email" name="email" type="email" autoComplete="email" required className="field" />
        </div>
        <div>
          <label htmlFor="password" className="label">{t("login.password")}</label>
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
        <SubmitButton className="w-full" pending={signup ? t("login.creating") : t("login.signingIn")}>
          {signup ? t("login.create") : t("nav.signIn")}
        </SubmitButton>
      </ActionForm>
      <p className="mt-6 text-sm text-muted">
        {signup ? t("login.already") : t("login.new")}{" "}
        <Link href={signup ? "/login" : "/login?mode=signup"} className="btn-link text-ink">
          {signup ? t("nav.signIn") : t("login.createLink")}
        </Link>
      </p>
    </div>
  );
}
