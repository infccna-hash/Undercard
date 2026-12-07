import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { createProfile } from "@/app/actions/profile";
import { getViewer } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";
import { LanguageSwitch } from "@/components/language-switch";

export const metadata: Metadata = { title: "Pick a handle" };

export default async function Onboarding() {
  const { user, profile } = await getViewer();
  if (!user) redirect("/login");
  if (profile) redirect("/");
  const t = await getT();
  return (
    <div className="mx-auto max-w-md pt-6">
      <LanguageSwitch current={t.locale} label={t("lang.label")} className="mb-6" />
      <h1 className="display-pop text-5xl sm:text-6xl">{t("onb.title")}</h1>
      <p className="mt-4 text-muted">{t("onb.sub")}</p>
      <ActionForm action={createProfile} className="mt-6 space-y-4">
        <div>
          <label htmlFor="handle" className="label">{t("onb.handle")}</label>
          <div className="flex items-center gap-2">
            <span className="text-lg font-semibold text-muted">@</span>
            <input
              id="handle"
              name="handle"
              required
              pattern="[a-z0-9_]{3,20}"
              title={t("onb.rule")}
              dir="ltr"
              autoCapitalize="off"
              autoComplete="username"
              className="field"
            />
          </div>
          <p className="mt-1 text-sm text-muted">{t("onb.rule")}</p>
        </div>
        <div>
          <label htmlFor="display_name" className="label">{t("onb.display")}</label>
          <input id="display_name" name="display_name" maxLength={40} className="field" />
        </div>
        <SubmitButton pending={t("onb.saving")}>{t("onb.submit")}</SubmitButton>
      </ActionForm>
    </div>
  );
}
