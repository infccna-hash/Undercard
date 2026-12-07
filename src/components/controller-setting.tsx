"use client";

import { useEffect, useState } from "react";
import { getController, setController, type Controller } from "@/lib/controller";
import { useT } from "@/lib/i18n/client";

/** Settings: pick moves with the dial, or with the old button grid. */
export function ControllerSetting() {
  const t = useT();
  const [c, setC] = useState<Controller>("dial");
  useEffect(() => setC(getController()), []);
  const pick = (next: Controller) => {
    setController(next);
    setC(next);
  };
  return (
    <fieldset className="space-y-2">
      <legend className="font-bold">{t("set.controller")}</legend>
      {(["dial", "grid"] as const).map((k) => (
        <label key={k} className="flex cursor-pointer items-center gap-2 text-sm font-medium">
          <input type="radio" name="controller" checked={c === k} onChange={() => pick(k)} className="size-4 accent-bruise" />
          {t(k === "dial" ? "set.controllerDial" : "set.controllerGrid")}
        </label>
      ))}
    </fieldset>
  );
}
