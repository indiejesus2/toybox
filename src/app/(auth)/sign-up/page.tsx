"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthCard, Field, FormMessage, SubmitButton } from "@/components/auth-ui";
import { authClient } from "@/lib/auth-client";

export default function SignUpPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const phone = String(form.get("phone") ?? "").trim();
    setPending(true);
    setError("");
    const { error } = await authClient.signUp.email({
      name: String(form.get("name")),
      email: String(form.get("email")),
      password: String(form.get("password")),
      callbackURL: "/families",
      ...(phone ? { phone } : {}),
    });
    setPending(false);
    if (error) {
      setError(error.message ?? "Could not create your account.");
      return;
    }
    router.push("/verify-email");
  }

  return (
    <AuthCard title="Create your account">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field label="Name" name="name" autoComplete="name" maxLength={100} required />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={8} required />
        <Field label="Phone (optional)" name="phone" type="tel" autoComplete="tel" maxLength={30} />
        <FormMessage>{error}</FormMessage>
        <SubmitButton pending={pending}>{pending ? "Creating…" : "Sign up"}</SubmitButton>
      </form>
      <p className="text-sm">
        Already have an account? <Link className="underline" href="/sign-in">Sign in</Link>
      </p>
    </AuthCard>
  );
}
