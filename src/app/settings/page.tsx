import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar } from "@/components/game-ui";
import { saveSettings } from "@/app/actions/profile";
import { requireFighter } from "@/lib/auth";
import { emailConfigured } from "@/lib/notify/email";
import { PushToggle } from "@/components/push-toggle";
import { InstallButton } from "@/components/install-button";
import { getT } from "@/lib/i18n/server";
import { STYLE_KEYS, STYLES, type Style } from "@/lib/game/engine";
import type { Key } from "@/lib/i18n/dict";
import { WalletLink } from "@/components/wallet-link";
import { chainConfig } from "@/lib/chain/config";

export const metadata: Metadata = { title: "Settings" };

const FACES = Array.from({ length: 12 }, (_, i) => i);

export default async function Settings() {
  const { profile: me } = await requireFighter();
  const t = await getT();
  const chain = chainConfig();
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <h1 className="display-pop text-5xl">{t("set.title")}</h1>
      {t.locale !== "en" ? <p className="text-sm font-medium text-muted">{t("set.partial")}</p> : null}

      <ActionForm action={saveSettings} className="space-y-8">
        <section className="card-game space-y-3 p-4">
          <h2 className="game text-lg">{t("set.name")}</h2>
          <label htmlFor="display_name" className="label">{t("set.nameLabel", { handle: me.handle })}</label>
          <input id="display_name" name="display_name" maxLength={40} defaultValue={me.display_name ?? ""} className="field" />
        </section>

        <fieldset className="card-game p-4">
          <legend className="sr-only">{t("set.face")}</legend>
          <h2 className="game text-lg" aria-hidden>{t("set.face")}</h2>
          <p className="text-sm font-medium text-muted">{t("set.faceText")}</p>
          <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6">
            {FACES.map((f) => (
              <label key={f} className="cursor-pointer">
                <input type="radio" name="avatar_style" value={f} defaultChecked={me.avatar_style === f} className="peer sr-only" />
                <span className="flex justify-center rounded-xl border-[3px] border-transparent p-1.5 peer-checked:border-ink peer-checked:bg-volt peer-focus-visible:outline peer-focus-visible:outline-2">
                  <FighterAvatar handle={me.handle} face={f} size={56} />
                </span>
                <span className="sr-only">{t("set.faceN", { n: f + 1 })}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="card-game p-4">
          <legend className="sr-only">{t("style.title")}</legend>
          <h2 className="game text-lg" aria-hidden>{t("style.title")}</h2>
          <p className="text-sm font-medium text-muted">{t("style.hint")}</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {[...STYLE_KEYS, ""].map((s) => (
              <label key={s || "none"} className="cursor-pointer">
                <input type="radio" name="style" value={s} defaultChecked={(me.style ?? "") === s} className="peer sr-only" />
                <span className="block h-full rounded-xl border-[3px] border-ink/20 p-3 peer-checked:border-ink peer-checked:bg-volt peer-focus-visible:outline peer-focus-visible:outline-2">
                  <span className="game block">{t((s ? `style.${s}` : "style.none") as Key)}</span>
                  {s ? (
                    <>
                      <span className="block text-sm font-medium">{t(`style.blurb.${s}` as Key)}</span>
                      <span className="mt-1 block text-xs font-bold text-bruise">{t("style.signature", { a: t(`act.${STYLES[s as Style].signature}` as Key) })}</span>
                    </>
                  ) : null}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <section className="card-game space-y-3 p-4">
          <h2 className="game text-lg">{t("set.lang")}</h2>
          <label htmlFor="locale" className="label">{t("set.langLabel")}</label>
          <select id="locale" name="locale" defaultValue={me.locale} className="field">
            <option value="en">English</option>
            <option value="fr">Français</option>
            <option value="ar">العربية</option>
          </select>
        </section>

        <section className="card-game space-y-2 p-4">
          <h2 className="game text-lg">{t("set.email")}</h2>
          <label className="flex items-start gap-2 text-sm font-semibold">
            <input type="checkbox" name="email_opt_in" defaultChecked={me.email_opt_in} className="mt-0.5 size-4 accent-blood" />
            <span>{t("set.emailText")}</span>
          </label>
          {!emailConfigured() ? <p className="text-xs font-medium text-muted">{t("set.emailOff")}</p> : null}
        </section>

        <SubmitButton className="w-full" pending={t("set.saving")}>{t("set.save")}</SubmitButton>
      </ActionForm>

      <WalletLink
        linked={me.wallet_address ?? null}
        network={{ chainId: chain.chainId, name: chain.name, rpc: chain.rpc, explorer: chain.explorer }}
      />

      <section className="card-game space-y-3 p-4">
        <h2 className="game text-lg">{t("set.device")}</h2>
        <PushToggle />
        <InstallButton />
      </section>
    </div>
  );
}
