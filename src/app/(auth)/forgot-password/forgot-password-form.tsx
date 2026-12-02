"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthCard, Field, FormMessage, SubmitButton } from "@/components/auth-ui";
import { authClient } from "@/lib/auth-client";
import { safeNextPath } from "@/lib/safe-next-path";

/** Reads ?next= from the URL, so it renders inside the page's Suspense boundary. */
export function ForgotPasswordFromUrl() {
  return <ForgotPasswordForm nextParam={useSearchParams().get("next")} />;
}

/**
 * `nextParam` (e.g. an invite) rides along in the reset link, so signing in afterwards goes back
 * there. `disabled` renders the static shell shown until the URL has been read on the client.
 */
export function ForgotPasswordForm({ nextParam, disabled = false }: { nextParam: string | null; disabled?: boolean }) {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email"));
    const redirectTo = nextParam
      ? `/reset-password?next=${encodeURIComponent(safeNextPath(nextParam, window.location.origin))}`
      : "/reset-password";
    setPending(true);
    setError("");
    const { error } = await authClient.requestPasswordReset({ email, redirectTo });
    setPending(false);
    if (error) setError(error.message ?? "Something went wrong.");
    else setSent(true);
  }

  return (
    <AuthCard title="Forgot your password?">
      {sent ? (
        <p>If that email has an account, a reset link is on its way.</p>
      ) : (
        <form method="post" onSubmit={onSubmit}>
          <fieldset disabled={disabled} className="flex flex-col gap-4">
            <Field label="Email" name="email" type="email" autoComplete="email" required />
            <FormMessage>{error}</FormMessage>
            <SubmitButton pending={pending}>{pending ? "Sending…" : "Send reset link"}</SubmitButton>
          </fieldset>
        </form>
      )}
      <p className="text-sm">
        <Link className="underline" href={nextParam ? `/sign-in?next=${encodeURIComponent(nextParam)}` : "/sign-in"}>
          Back to sign in
        </Link>
      </p>
    </AuthCard>
  );
}
