"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, SubmitEvent } from "react";
import { AuthCard, Field, FormMessage, SubmitButton } from "@/components/auth-ui";
import { authClient } from "@/lib/auth-client";
import { safeNextPath } from "@/lib/safe-next-path";

/** Reads ?next= from the URL, so it renders inside the page's Suspense boundary. */
export function SignInFromUrl() {
  return <SignInForm nextParam={useSearchParams().get("next")} />;
}

/** `disabled` renders the static shell shown until the URL has been read on the client. */
export function SignInForm({ nextParam, disabled = false }: { nextParam: string | null; disabled?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const email = String(form.get("email"));
    const next = safeNextPath(nextParam, window.location.origin);
    setPending(true);
    setError("");
    const { error } = await authClient.signIn.email({ email, password: String(form.get("password")) });
    if (error) {
      if (error.code === "EMAIL_NOT_VERIFIED") {
        const resend = await authClient.sendVerificationEmail({ email, callbackURL: next });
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
    formEl.reset();
    setPending(false);
    router.push(next);
    router.refresh();
  }

  return (
    <AuthCard title="Sign in">
      <form method="post" onSubmit={onSubmit}>
        <fieldset disabled={disabled} className="flex flex-col gap-4">
          <Field label="Email" name="email" type="email" autoComplete="email" required />
          <Field label="Password" name="password" type="password" autoComplete="current-password" required />
          <FormMessage>{error}</FormMessage>
          <SubmitButton pending={pending}>{pending ? "Signing in…" : "Sign in"}</SubmitButton>
        </fieldset>
      </form>
      <p className="text-sm">
        <Link
          className="inline-block min-h-11 py-3 underline"
          href={nextParam ? `/forgot-password?next=${encodeURIComponent(nextParam)}` : "/forgot-password"}
        >
          Forgot password?
        </Link>
      </p>
      <p className="text-sm">
        New here? <Link className="underline" href={nextParam ? `/sign-up?next=${encodeURIComponent(nextParam)}` : "/sign-up"}>Create an account</Link>
      </p>
    </AuthCard>
  );
}
