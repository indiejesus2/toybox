"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthCard, Field, FormMessage, SubmitButton } from "@/components/auth-ui";
import { authClient } from "@/lib/auth-client";
import { safeNextPath } from "@/lib/safe-next-path";

/** Reads ?next= from the URL, so it renders inside the page's Suspense boundary. */
export function SignUpFromUrl() {
  return <SignUpForm nextParam={useSearchParams().get("next")} />;
}

/** `disabled` renders the static shell shown until the URL has been read on the client. */
export function SignUpForm({ nextParam, disabled = false }: { nextParam: string | null; disabled?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const next = safeNextPath(nextParam, window.location.origin);
    const phone = String(form.get("phone") ?? "").trim();
    setPending(true);
    setError("");
    const { error } = await authClient.signUp.email({
      name: String(form.get("name")),
      email: String(form.get("email")),
      password: String(form.get("password")),
      callbackURL: next,
      ...(phone ? { phone } : {}),
    });
    setPending(false);
    if (error) {
      setError(error.message ?? "Could not create your account.");
      return;
    }
    formEl.reset();
    router.push(nextParam ? `/verify-email?next=${encodeURIComponent(next)}` : "/verify-email");
  }

  return (
    <AuthCard title="Create your account">
      <form method="post" onSubmit={onSubmit}>
        <fieldset disabled={disabled} className="flex flex-col gap-4">
        <Field label="Name" name="name" autoComplete="name" maxLength={100} required />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={8} required />
        <Field label="Phone (optional)" name="phone" type="tel" autoComplete="tel" maxLength={30} />
        <FormMessage>{error}</FormMessage>
        <SubmitButton pending={pending}>{pending ? "Creating…" : "Sign up"}</SubmitButton>
        </fieldset>
      </form>
      <p className="text-sm">
        Already have an account? <Link className="underline" href={nextParam ? `/sign-in?next=${encodeURIComponent(nextParam)}` : "/sign-in"}>Sign in</Link>
      </p>
    </AuthCard>
  );
}
