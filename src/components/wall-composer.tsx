"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { postToWall } from "@/app/actions/wall";
import { POST_MAX } from "@/lib/game/wall-rules";
import type { ActionState } from "@/lib/types";
import { useT } from "@/lib/i18n/client";
import { localizeMessage } from "@/lib/i18n/messages";

/** Say something to the club. Same rules as the Locker Room: no links, contact details or payment handles. */
export function WallComposer({ children }: { children?: React.ReactNode }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(postToWall, null);
  const t = useT();
  const [text, setText] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) setText("");
  }, [state]);
  return (
    <div className="card-game space-y-2.5 p-3.5">
      <form ref={form} action={action} className="space-y-2.5">
        <label htmlFor="wall-say" className="block font-bold">{t("say.label")}</label>
        <textarea
          id="wall-say"
          name="body"
          rows={2}
          maxLength={POST_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) form.current?.requestSubmit();
          }}
          placeholder={t("say.placeholder")}
          className="field w-full resize-y text-base"
        />
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 text-xs font-medium text-muted">
            {t("say.rule", { n: text.length, max: POST_MAX })}
          </span>
          <button type="submit" disabled={pending || !text.trim()} className="btn px-5 py-2">{pending ? t("say.posting") : t("say.post")}</button>
        </div>
        {state?.error ? <p role="alert" className="text-sm font-medium text-blood">{localizeMessage(t.locale, state.error)}</p> : null}
      </form>
      {children}
    </div>
  );
}
