"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthCard, Field, FormMessage, SubmitButton } from "@/components/auth-ui";
import { authClient } from "@/lib/auth-client";

export function ResetPasswordForm() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token");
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
    router.push("/sign-in");
  }

  if (!token || params.get("error")) {
    return (
      <AuthCard title="Reset password">
        <p>This reset link is invalid or has expired.</p>
        <Link className="underline" href="/forgot-password">Request a new link</Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={8} required />
        <FormMessage>{error}</FormMessage>
        <SubmitButton pending={pending}>{pending ? "Saving…" : "Reset password"}</SubmitButton>
      </form>
    </AuthCard>
  );
}
