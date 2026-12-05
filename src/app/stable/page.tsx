import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar } from "@/components/game-ui";
import { signFighterAction, switchFighterAction } from "@/app/actions/stable";
import { requireFighter } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";
import type { Key } from "@/lib/i18n/dict";
import { healingTimes, maxHpFor } from "@/lib/game/engine";
import { STYLE_KEYS } from "@/lib/game/ring";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureStable, listStable, stableSlots } from "@/lib/game/stable";
import type { Profile } from "@/lib/types";

export const metadata: Metadata = { title: "Stable" };

const FACES = Array.from({ length: 12 }, (_, i) => i);

export default async function Stable() {
  const { profile: viewer } = await requireFighter();
  const t = await getT();
  await ensureStable(viewer);
  const db = createAdminClient();
  const { data: fresh } = await db.from("profiles").select("*").eq("id", viewer.id).single<Profile>();
  const me = fresh ?? viewer;
  const [fighters, slots, open] = await Promise.all([
    listStable(me),
    stableSlots(me),
    db.from("fights").select("id", { count: "exact", head: true })
      .or(`challenger_id.eq.${me.id},opponent_id.eq.${me.id}`).in("status", ["pending", "active"]),
  ]);
  const busy = (open.count ?? 0) > 0;
  const canSign = fighters.length < slots;

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-2">
        <h1 className="display-pop text-5xl">{t("stable.title")}</h1>
        <p className="font-medium text-muted">{t("stable.intro")}</p>
        <p className="text-sm font-bold">{t("stable.slots", { n: fighters.length, max: slots })}</p>
      </div>

      <ul className="grid gap-4 sm:grid-cols-2">
        {fighters.map((f) => {
          const heal = healingTimes(f.bruises, f.bruises_at);
          return (
            <li key={f.id} className={`card-game flex gap-4 p-4 ${f.active ? "bg-volt-soft" : ""}`}>
              <FighterAvatar handle={`${me.handle}-${f.id}`} face={f.avatar_style} size={72} />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="game truncate text-lg">{f.name}</p>
                {f.style ? <p className="text-xs font-bold uppercase text-muted">{t(`style.${f.style}` as Key)}</p> : null}
                <p className="text-sm font-bold">{t("stable.health", { hp: maxHpFor(heal?.left ?? 0) })}</p>
                <p className="text-sm font-medium text-muted">
                  {heal ? t("stable.bruises", { n: heal.left, h: Math.ceil(heal.allMs / 3_600_000) }) : t("stable.fresh")}
                </p>
                {f.active ? (
                  <p className="text-xs font-bold uppercase tracking-wide">{t("stable.active")}</p>
                ) : (
                  <ActionForm action={switchFighterAction}>
                    <input type="hidden" name="fighter" value={f.id} />
                    <SubmitButton variant="quiet" className="mt-1 px-3 py-1.5 text-sm" disabled={busy}>{t("stable.sendIn")}</SubmitButton>
                  </ActionForm>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {busy && fighters.length > 1 ? <p className="text-sm font-medium text-muted">{t("stable.busyNote")}</p> : null}

      {canSign ? (
        <ActionForm action={signFighterAction} className="card-game space-y-4 p-4">
          <h2 className="game text-lg">{t("stable.signTitle")}</h2>
          <div className="space-y-1">
            <label htmlFor="stable-name" className="label">{t("stable.name")}</label>
            <input id="stable-name" name="name" required minLength={2} maxLength={24} className="field" />
          </div>
          <fieldset>
            <legend className="label">{t("stable.face")}</legend>
            <div className="mt-2 grid grid-cols-6 gap-2">
              {FACES.map((n) => (
                <label key={n} className="cursor-pointer">
                  <input type="radio" name="face" value={n} defaultChecked={n === 0} className="peer sr-only" />
                  <span className="flex justify-center rounded-xl border-[3px] border-transparent p-1 peer-checked:border-ink peer-checked:bg-volt peer-focus-visible:outline peer-focus-visible:outline-2">
                    <FighterAvatar handle={`${me.handle}-new`} face={n} size={44} />
                  </span>
                  <span className="sr-only">{t("set.faceN", { n: n + 1 })}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="space-y-1">
            <label htmlFor="stable-style" className="label">{t("stable.style")}</label>
            <select id="stable-style" name="style" className="field" defaultValue="">
              <option value="">{t("stable.noStyle")}</option>
              {STYLE_KEYS.map((s) => <option key={s} value={s}>{t(`style.${s}` as Key)}</option>)}
            </select>
          </div>
          <SubmitButton pending={t("stable.signing")}>{t("stable.sign")}</SubmitButton>
        </ActionForm>
      ) : (
        <p className="text-sm font-medium text-muted">{slots < 2 ? t("stable.locked") : t("stable.full")}</p>
      )}
    </div>
  );
}
