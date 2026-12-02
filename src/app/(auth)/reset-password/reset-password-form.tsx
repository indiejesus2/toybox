"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthCard, Field, FormMessage, SubmitButton } from "@/components/auth-ui";
import { authClient } from "@/lib/auth-client";
import { safeNextPath } from "@/lib/safe-next-path";

/** Reads ?token= / ?error= / ?next= from the URL, so it renders inside the page's Suspense boundary. */
export function ResetPasswordFromUrl() {
  const params = useSearchParams();
  return (
    <ResetPasswordForm
      token={params.get("token")}
      failed={Boolean(params.get("error"))}
      nextParam={params.get("next")}
    />
  );
}

/**
 * `nextParam` (e.g. an invite) is passed on to sign-in. `disabled` renders the static shell shown
 * until the URL has been read on the client.
 */
export function ResetPasswordForm({
  token,
  failed = false,
  nextParam = null,
  disabled = false,
}: {
  token: string | null;
  failed?: boolean;
  nextParam?: string | null;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!token) return;
    const newPassword = String(new FormData(e.currentTarget).get("password"));
    setPending(true);
    setError("");
    const { error } = await authClient.resetPassword({ newPassword, token });
    setPending(false);
    if (error) {
      setError(error.message ?? "Could not reset your password.");
      return;
    }
    router.push(
      nextParam
        ? `/sign-in?next=${encodeURIComponent(safeNextPath(nextParam, window.location.origin))}`
        : "/sign-in",
    );
  }

  if (!disabled && (!token || failed)) {
    return (
      <AuthCard title="Reset password">
        <p>This reset link is invalid or has expired.</p>
        <Link
          className="underline"
          href={nextParam ? `/forgot-password?next=${encodeURIComponent(nextParam)}` : "/forgot-password"}
        >
          Request a new link
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password">
      <form method="post" onSubmit={onSubmit}>
        <fieldset disabled={disabled} className="flex flex-col gap-4">
          <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={8} required />
          <FormMessage>{error}</FormMessage>
          <SubmitButton pending={pending}>{pending ? "Saving…" : "Reset password"}</SubmitButton>
        </fieldset>
      </form>
    </AuthCard>
  );
}
