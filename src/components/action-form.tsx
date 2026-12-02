"use client";

import { startTransition, useActionState, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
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
 * Shows an action's error inline. When the result says the screen is out of date (`refresh`), it
 * also offers a Refresh button; the message stays until the fresh data has arrived.
 */
export function ActionError({ state }: { state: ActionResult<unknown> | null }) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [cleared, setCleared] = useState<ActionResult<unknown> | null>(null);
  if (!state || state.ok || !("error" in state) || state === cleared) return null;
  return (
    <div className="flex flex-col items-start gap-1">
      <FormMessage>{state.error}</FormMessage>
      {state.refresh && (
        <button
          type="button"
          disabled={refreshing}
          className={buttonClass("secondary")}
          onClick={() =>
            startRefresh(() => {
              setCleared(state);
              router.refresh();
            })
          }
        >
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      )}
    </div>
  );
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
  ariaLabel,
  confirmMessage,
  successMessage,
  resetOnSuccess = true,
  className = "flex flex-col gap-4",
  children,
}: {
  action: FormAction;
  submitLabel: string;
  pendingLabel?: string;
  variant?: keyof typeof BUTTON_STYLES;
  /** Accessible name for the button when the visible label needs context, e.g. which item. */
  ariaLabel?: string;
  /** Ask before submitting, e.g. for deletes. */
  confirmMessage?: string;
  /** Shown under the button after a successful save. */
  successMessage?: string;
  /** Clear the fields after a successful save (default). Turn off for edit forms that keep their values. */
  resetOnSuccess?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState<ActionResult<unknown> | null, FormData>(
    async (prev, formData) => {
      const result = await action(prev, formData);
      if (result.ok && resetOnSuccess) formRef.current?.reset();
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
    <form ref={formRef} method="post" onSubmit={onSubmit} className={className}>
      {children}
      <button type="submit" disabled={pending} aria-label={ariaLabel} className={buttonClass(variant)}>
        {pending ? (pendingLabel ?? submitLabel) : submitLabel}
      </button>
      <ActionError state={state} />
      {successMessage && state?.ok && (
        <p role="status" className="text-sm text-green-800">
          {successMessage}
        </p>
      )}
    </form>
  );
}
