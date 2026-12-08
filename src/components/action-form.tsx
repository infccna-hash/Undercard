"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "@/lib/types";
import { useT } from "@/lib/i18n/client";
import { localizeMessage } from "@/lib/i18n/messages";

type Action = (state: ActionState, form: FormData) => Promise<ActionState>;

/** A form bound to a server action, with inline success / error text. */
export function ActionForm({
  action,
  children,
  className,
}: {
  action: Action;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  const { locale } = useT();
  return (
    <form action={formAction} className={className}>
      {children}
      {state?.error ? (
        <p role="alert" className="mt-2 text-sm font-medium text-blood">{localizeMessage(locale, state.error)}</p>
      ) : state?.ok ? (
        <p role="status" className="mt-2 text-sm font-medium text-win">{localizeMessage(locale, state.ok)}</p>
      ) : null}
    </form>
  );
}

export function SubmitButton({
  children,
  pending,
  variant = "solid",
  className = "",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { pending?: string; variant?: "solid" | "quiet" }) {
  const status = useFormStatus();
  return (
    <button
      {...rest}
      type="submit"
      disabled={status.pending || rest.disabled}
      className={`${variant === "solid" ? "btn" : "btn-quiet"} ${className}`}
    >
      {status.pending && pending ? pending : children}
    </button>
  );
}
