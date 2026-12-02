"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthCard, Field, FormMessage, SubmitButton } from "@/components/auth-ui";
import { authClient } from "@/lib/auth-client";
import { safeNextPath } from "@/lib/safe-next-path";

export function SignInForm() {
  const router = useRouter();
  const nextParam = useSearchParams().get("next");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    setPending(true);
    setError("");
    const { error } = await authClient.signIn.email({ email, password: String(form.get("password")) });
    if (error) {
      if (error.code === "EMAIL_NOT_VERIFIED") {
        const resend = await authClient.sendVerificationEmail({ email, callbackURL: "/families" });
        setError(
          resend.error
            ? "Couldn't send a new link — try again in a minute."
            : "Please confirm your email first — we've sent you a new link.",
        );
      } else {
        setError(error.message ?? "Could not sign in.");
      }
      setPending(false);
      return;
    }
    router.push(safeNextPath(nextParam, window.location.origin));
    router.refresh();
  }

  return (
    <AuthCard title="Sign in">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
        <FormMessage>{error}</FormMessage>
        <SubmitButton pending={pending}>{pending ? "Signing in…" : "Sign in"}</SubmitButton>
      </form>
      <p className="text-sm">
        <Link className="inline-block min-h-11 py-3 underline" href="/forgot-password">Forgot password?</Link>
      </p>
      <p className="text-sm">
        New here? <Link className="underline" href="/sign-up">Create an account</Link>
      </p>
    </AuthCard>
  );
}
