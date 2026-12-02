"use client";

import { startTransition, useActionState, useRef, type FormEvent, type ReactNode } from "react";
import type { ActionResult } from "@/server/action-errors";
import { FormMessage } from "@/components/auth-ui";

export type FormAction = (prev: ActionResult<unknown> | null, formData: FormData) => Promise<ActionResult<unknown>>;

const BUTTON_STYLES = {
  primary: "bg-foreground text-background",
  secondary: "border border-stone-400 bg-white text-stone-900",
  danger: "border border-red-300 bg-white text-red-700",
} as const;

export function buttonClass(variant: keyof typeof BUTTON_STYLES = "primary") {
  return `min-h-11 rounded-lg px-4 text-base font-medium disabled:opacity-60 ${BUTTON_STYLES[variant]}`;
}

/**
 * A form that calls a Server Action and shows its error inline. Fields keep their values on error
 * (we submit manually, so React doesn't reset the form) and are cleared after a successful save.
 */
export function ActionForm({
  action,
  submitLabel,
  pendingLabel,
  variant = "primary",
  confirmMessage,
  className = "flex flex-col gap-4",
  children,
}: {
  action: FormAction;
  submitLabel: string;
  pendingLabel?: string;
  variant?: keyof typeof BUTTON_STYLES;
  /** Ask before submitting, e.g. for deletes. */
  confirmMessage?: string;
  className?: string;
  children?: ReactNode;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState<ActionResult<unknown> | null, FormData>(
    async (prev, formData) => {
      const result = await action(prev, formData);
      if (result.ok) formRef.current?.reset();
      return result;
    },
    null,
  );

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    const formData = new FormData(e.currentTarget);
    startTransition(() => formAction(formData));
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className={className}>
      {children}
      <button type="submit" disabled={pending} className={buttonClass(variant)}>
        {pending ? (pendingLabel ?? submitLabel) : submitLabel}
      </button>
      <FormMessage>{state && !state.ok && "error" in state ? state.error : null}</FormMessage>
    </form>
  );
}
