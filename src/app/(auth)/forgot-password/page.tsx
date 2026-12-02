"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthCard, Field, FormMessage, SubmitButton } from "@/components/auth-ui";
import { authClient } from "@/lib/auth-client";

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email"));
    setPending(true);
    setError("");
    const { error } = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
    setPending(false);
    if (error) setError(error.message ?? "Something went wrong.");
    else setSent(true);
  }

  return (
    <AuthCard title="Forgot your password?">
      {sent ? (
        <p>If that email has an account, a reset link is on its way.</p>
      ) : (
        <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
          <Field label="Email" name="email" type="email" autoComplete="email" required />
          <FormMessage>{error}</FormMessage>
          <SubmitButton pending={pending}>{pending ? "Sending…" : "Send reset link"}</SubmitButton>
        </form>
      )}
      <p className="text-sm">
        <Link className="underline" href="/sign-in">Back to sign in</Link>
      </p>
    </AuthCard>
  );
}
