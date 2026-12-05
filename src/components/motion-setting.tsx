"use client";

import { useEffect, useState } from "react";
import { getMotion, setMotion, type Motion } from "@/lib/motion";
import { useT } from "@/lib/i18n/client";

/** Settings: follow the device's reduce-motion setting, or always animate fights. */
export function MotionSetting() {
  const t = useT();
  const [m, setM] = useState<Motion>("system");
  const [deviceReduces, setDeviceReduces] = useState(false);
  useEffect(() => {
    setM(getMotion());
    setDeviceReduces(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);
  const pick = (next: Motion) => {
    setMotion(next);
    setM(next);
  };
  return (
    <fieldset className="space-y-2">
      <legend className="font-bold">{t("set.motion")}</legend>
      {(["system", "full"] as const).map((k) => (
        <label key={k} className="flex cursor-pointer items-center gap-2 text-sm font-medium">
          <input type="radio" name="motion" checked={m === k} onChange={() => pick(k)} className="size-4 accent-bruise" />
          {t(k === "system" ? "set.motionSystem" : "set.motionFull")}
        </label>
      ))}
      {deviceReduces && m === "system" ? <p className="text-xs font-bold text-muted">{t("set.motionOff")}</p> : null}
    </fieldset>
  );
}
